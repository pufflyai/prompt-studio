import { getDeployed, type WorkspaceAccess } from "./deployed-controller";
import type { ControllerMachine } from "./machines";
import type { WorkspaceActivity, WorkspaceCount } from "./workspace-history";
import { integrate, type MonitoringWindow } from "./workspace-monitoring-data";

const jobFamily = "workspace-job";

export const projectTemplateName = (machine: ControllerMachine) =>
  machine.template.name === jobFamily ? machine.metadata?.project_template : undefined;

function timeline(deltas: Map<number, number>, { from, to }: MonitoringWindow) {
  const points: WorkspaceCount[] = [];
  let count = 0;
  for (const [time, delta] of [...deltas].sort(([a], [b]) => a - b)) {
    count += delta;
    // Fractional bucket averages can leave floating-point residue at zero.
    if (Math.abs(count - Math.round(count)) < 1e-9) count = Math.round(count);
    if (delta || time === from || time === to) points.push({ time, count });
  }
  return points;
}

function recordJob(
  groups: Map<string, Map<number, number>>,
  machine: ControllerMachine,
  { from, to }: MonitoringWindow,
) {
  if (!machine.ready_at || machine.template.name !== jobFamily) return;
  const start = Math.max(from, Date.parse(machine.ready_at));
  const stop = machine.terminal_at ? Date.parse(machine.terminal_at) : Infinity;
  if (stop <= from || start > to) return;
  const name = projectTemplateName(machine);
  if (!name || name === jobFamily) return;
  const deltas =
    groups.get(name) ??
    new Map([
      [from, 0],
      [to, 0],
    ]);
  deltas.set(start, (deltas.get(start) ?? 0) + 1);
  if (stop <= to) deltas.set(stop, (deltas.get(stop) ?? 0) - 1);
  groups.set(name, deltas);
}

async function jobGroups(access: WorkspaceAccess, window: MonitoringWindow, signal: AbortSignal) {
  const { from } = window;
  const groups = new Map<string, Map<number, number>>();
  const query = new URLSearchParams({ template: jobFamily, limit: "200" });
  // Jobs have a two-hour maximum lifetime. Include jobs launched before the window.
  query.set("created_after", new Date(from - 3 * 3600000).toISOString());
  try {
    for (;;) {
      const page = await getDeployed<{ items: ControllerMachine[]; next_cursor: string | null }>(
        access,
        `/v1/workspaces?${query}`,
        signal,
      );
      for (const machine of page.items) {
        recordJob(groups, machine, window);
      }
      if (!page.next_cursor) break;
      query.set("cursor", page.next_cursor);
    }
  } catch {
    signal.throwIfAborted();
    return new Map<string, Map<number, number>>();
  }
  return groups;
}

function addHistory(deltas: Map<number, number>, points: WorkspaceCount[]) {
  let previous = 0;
  for (const { time, count } of points) {
    deltas.set(time, (deltas.get(time) ?? 0) + count - previous);
    previous = count;
  }
}

// PocketCoder compacts very large histories into 168 time-weighted averages
// followed by the exact running count. Subtract only comparable observations.
function alignCompactedHistory(
  groups: Map<string, Map<number, number>>,
  points: WorkspaceCount[],
  window: MonitoringWindow,
) {
  const { from, to } = window;
  if (points.length !== 169 || !points.every(({ time }, i) => time === from + Math.round(((to - from) * i) / 168)))
    return;
  const buckets = points.slice(1).map(({ time }, i) => ({ from: points[i]!.time, to: time }));
  for (const deltas of groups.values()) {
    const exact = timeline(deltas, window);
    const durations = integrate(exact, buckets);
    const averages = buckets.map(({ from, to }, i) => ({ time: from, count: durations[i]! / (to - from) }));
    deltas.clear();
    addHistory(deltas, [...averages, exact.at(-1)!]);
  }
}

// The activity endpoint knows only the shared runtime. Resolve the names from
// account-scoped machine metadata without changing the controller's totals.
export async function projectTemplateHistory(
  access: WorkspaceAccess,
  activity: WorkspaceActivity,
  window: MonitoringWindow,
  signal: AbortSignal,
  rates: ReadonlyMap<string, number>,
) {
  const shared = activity.byTemplate?.find((row) => row.template === jobFamily);
  if (!shared || !activity.byTemplate) return { activity, pricing: activity };
  const groups = await jobGroups(access, window, signal);
  if (!groups.size) return { activity, pricing: activity };
  alignCompactedHistory(groups, shared.points, window);
  // Activity may cover more principals than the machine list. Keep any
  // unmatched jobs in the shared series so the breakdown preserves totals.
  const remaining = new Map<number, number>();
  addHistory(remaining, shared.points);
  for (const deltas of groups.values()) {
    for (const [time, delta] of deltas) remaining.set(time, (remaining.get(time) ?? 0) - delta);
  }
  const residual = timeline(remaining, window);
  if (residual.some((point) => point.count < 0)) return { activity, pricing: activity };
  const byTemplate: NonNullable<WorkspaceActivity["byTemplate"]> = [];
  if (residual.some((point) => point.count > 0)) byTemplate.push({ template: jobFamily, points: residual });
  // Keep the runtime rate fallback for jobs even if a controller template
  // shares their display name. Combine those counts only for the chart.
  const pricing = [...byTemplate, ...activity.byTemplate.filter((row) => row !== shared)];
  for (const [name, deltas] of groups) {
    pricing.push({ template: rates.has(name) ? name : jobFamily, points: timeline(deltas, window) });
  }
  for (const row of activity.byTemplate) {
    if (row === shared) continue;
    const deltas = groups.get(row.template);
    if (deltas) addHistory(deltas, row.points);
    else byTemplate.push(row);
  }
  for (const [template, deltas] of groups) byTemplate.push({ template, points: timeline(deltas, window) });
  return { activity: { ...activity, byTemplate }, pricing: { ...activity, byTemplate: pricing } };
}
