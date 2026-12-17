import type { WorkspaceActivity, WorkspaceCount } from "./workspace-history";
import type { MonitoringWindow } from "./workspace-monitoring-data";

const minute = 60_000;
const day = 1440 * minute;
export const retentionMs = 7 * day;
export const presets = [
  ["15m", 15, "last-15-minutes", "Last 15 minutes"],
  ["30m", 30, "last-30-minutes", "Last 30 minutes"],
  ["hour", 60, "last-hour", "Last hour"],
  ["4h", 240, "last-4-hours", "Last 4 hours"],
  ["12h", 720, "last-12-hours", "Last 12 hours"],
  ["day", 1440, "last-24-hours", "Last 24 hours"],
  ["2d", 2880, "last-2-days", "Last 2 days"],
  ["week", 10080, "last-7-days", "Last 7 days"],
] as const;

export function periodBounds(value: string, now = Date.now()) {
  const preset = presets.find(([key]) => key === value);
  if (preset) return { from: now - preset[1] * minute, to: now };
  const period = fixedPeriod(value);
  if (period && period.from >= now - retentionMs && period.to <= now) return period;
}

export function fixedPeriod(value: string) {
  const match = /^(\d{13}):(\d{13})$/.exec(value);
  const from = Number(match?.[1]);
  const to = Number(match?.[2]);
  if (!match || from % minute || to % minute || to - from < minute) return;
  return { from, to };
}

export function controllerRange(value: string, now = Date.now()) {
  const bounds = periodBounds(value, now);
  if (!bounds) throw new Error("Choose a period within the last seven days.");
  const length = now - bounds.from;
  if (length <= 3600000) return "hour";
  if (length <= day) return "day";
  return "week";
}

// Controller activity uses a step function. Carry the last observed count
// across both boundaries, after shared job histories have been reconciled.
export function sliceActivity(activity: WorkspaceActivity, { from, to }: MonitoringWindow) {
  function clip(points: WorkspaceCount[]) {
    if (!points.length) return [];
    const at = (time: number) => ({ time, count: points.findLast((p) => p.time <= time)?.count ?? 0 });
    return [at(from), ...points.filter((p) => p.time > from && p.time < to), at(to)];
  }
  const points = clip(activity.points);
  return {
    points,
    running: points.at(-1)?.count ?? 0,
    peak: points.reduce((max, p) => Math.max(max, p.count), 0),
    byTemplate: activity.byTemplate
      ?.map((row) => ({ ...row, points: clip(row.points) }))
      .filter((row) => row.points.some((p) => p.count > 0)),
  };
}
