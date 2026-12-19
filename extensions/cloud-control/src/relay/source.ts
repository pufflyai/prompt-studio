import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { estimateGcpComputeCost, gcpComputeCostUnavailable } from "../gcp-compute-cost";
import { periodBounds } from "../monitoring-period";
import type { MonitoringWindow } from "../workspace-monitoring-data";
import { localOnly, MonitoringAccessError, MonitoringNotConfiguredError, openMonitoring } from "./connection";
import {
  checks,
  lanes,
  type Panel,
  type Point,
  panelDefinitions,
  type Snapshot,
  type State,
  visible,
  windows,
} from "./model";

export const inputSchema = z.object({
  timeRange: z.string().optional(),
  range: z.enum(["1h", "24h", "7d"]).default("24h"),
  section: z
    .enum(["Overview", "Sync", "Storage", "Infrastructure", "Failures", "Health", "Charts"])
    .default("Overview"),
});
const sample = z.tuple([z.number().finite(), z.string().max(64)]);
const resultSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    result: z
      .array(
        z.object({
          metric: z.record(z.string(), z.string().max(128)),
          values: z.array(sample).max(1200).optional(),
          value: sample.optional(),
        }),
      )
      .max(50),
  }),
});
type Series = z.infer<typeof resultSchema>["data"]["result"];
const stateFor = (value: string | undefined): State =>
  (
    ({ "1": "ok", "2": "warning", "0": "critical", "-2": "not-configured", "-3": "unsupported" }) as Record<
      string,
      State
    >
  )[value ?? ""] ?? "unknown";

function observedCount(sample: string | undefined) {
  const count = sample?.trim() ? Number(sample) : NaN;
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

const deploymentCountMetrics = {
  extensions: "pstdio_psx_available_extensions",
  accounts: "pstdio_manager_user_accounts",
};

export async function readDeploymentCounts(ctx: CommandContext) {
  const unavailable = { extensions: null, accounts: null };
  try {
    const { backends, query } = await openMonitoring(ctx);
    if (backends?.metrics === false) return unavailable;
    const body = await query("/metrics", new URLSearchParams({ view: "counts" }));
    const { result } = resultSchema.parse(body).data;
    const count = (metric: string) => {
      const values = result.flatMap(({ metric: labels, value }) => {
        const observed = observedCount(value?.[1]);
        return labels.__name__ === metric && observed !== null ? [observed] : [];
      });
      return values.length ? Math.max(...values) : null;
    };
    return { extensions: count(deploymentCountMetrics.extensions), accounts: count(deploymentCountMetrics.accounts) };
  } catch {
    ctx.signal.throwIfAborted();
    return unavailable;
  }
}

// Prometheus accepts whole seconds. Divide the selected interval exactly so
// the first completed bin cannot include observations from before the range.
function historySteps(duration: number, minimumStep: number) {
  let steps = Math.min(120, Math.floor(duration / minimumStep));
  while (steps > 1 && duration % steps !== 0) steps--;
  return steps;
}

function monitoringHistoryQuery(search: URLSearchParams, window: MonitoringWindow) {
  const start = window.from / 1000;
  const end = window.to / 1000;
  const steps = historySteps(end - start, 1);
  const step = (end - start) / steps;
  search.set("start", String(start));
  search.set("end", String(end));
  search.set("step", String(step));
  return { start, end, step, steps };
}

export async function readActiveNodes(ctx: CommandContext, window?: MonitoringWindow) {
  try {
    const { backends, query } = await openMonitoring(ctx);
    if (backends?.metrics === false) return { activeNodes: null };
    const search = new URLSearchParams({ view: "nodes" });
    const domain = window && monitoringHistoryQuery(search, window);
    const body = await query("/metrics", search);
    const { result } = resultSchema.parse(body).data;
    const aggregate = result.length === 1 ? result[0] : undefined;
    if (!domain) return { activeNodes: observedCount(aggregate?.value?.[1]) };

    const observations = new Map(aggregate?.values);
    const points = Array.from({ length: domain.steps + 1 }, (_, index) => {
      const time = domain.start + index * domain.step;
      return { time, value: observedCount(observations.get(time)) };
    });
    return {
      activeNodes: points.at(-1)?.value ?? null,
      nodeHistory: { start: domain.start, end: domain.end, points },
    };
  } catch {
    ctx.signal.throwIfAborted();
    return { activeNodes: null };
  }
}

export async function readGcpComputeCost(ctx: CommandContext, now = new Date()) {
  try {
    const { backends, query } = await openMonitoring(ctx);
    if (backends?.metrics === false) return gcpComputeCostUnavailable;
    const end = Math.floor(now.getTime() / 1000);
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000;
    const hour = end - (end % 3600);
    // Fix completed intervals to the UTC clock across refreshes. The gateway
    // accepts up to 30 days per range and requires at least one full step.
    const start = Math.max(monthStart - 3600, hour - 30 * 86400);
    const read = async (bounds: Record<string, string>) => {
      const search = new URLSearchParams({ view: "gke-instances", ...bounds });
      return resultSchema.parse(await query("/metrics", search)).data.result;
    };
    const [history, current] = await Promise.all([
      read({ start: String(start), end: String(hour), step: "3600" }),
      end === hour ? [] : read({ time: String(end) }),
    ]);
    return estimateGcpComputeCost([...history, ...current], end);
  } catch (error) {
    ctx.signal.throwIfAborted();
    if (error instanceof MonitoringNotConfiguredError)
      return { ...gcpComputeCostUnavailable, reason: "monitoring-disabled" as const };
    if (error instanceof MonitoringAccessError)
      return { ...gcpComputeCostUnavailable, reason: "monitoring-access" as const };
    return gcpComputeCostUnavailable;
  }
}

const label = (id: string, metric: Record<string, string>) => {
  if (id === "latency")
    return (
      ({ "0.5": "p50", "0.95": "p95", "0.99": "p99" } as Record<string, string>)[metric.quantile ?? ""] ?? "Latency"
    );
  const labels: Record<string, [string, RegExp]> = {
    errors: ["status", /^[45]\d\d$/],
    storage: ["kind", /^(updates|states|blobs)$/],
    resources: ["resource", /^(cpu|memory)$/],
    capacity: ["account", /^[a-z][a-z0-9-]{0,23}$/],
    ingestion: ["source", /^(relay|observer|prober|collector)$/],
  };
  if (id === "deployments")
    return /^(sha256-[a-f0-9]{64}|[a-f0-9]{7,40}|v\d+\.\d+\.\d+)$/.test(metric.release ?? "")
      ? metric.release!
      : "Unreported build";
  const definition = labels[id];
  if (!definition) return "Observed";
  const value = metric[definition[0]] ?? "";
  return definition[1].test(value) ? value : "Observed";
};
const pointsFor = (id: string, series: Series, start: number, end: number, step: number): Point[] =>
  series.flatMap((entry) => {
    const values = new Map(
      (entry.values ?? (entry.value ? [entry.value] : [])).map(([time, value]) => [Math.round(time), Number(value)]),
    );
    const times =
      id === "capacity"
        ? [end]
        : Array.from({ length: Math.floor((end - start) / step) + 1 }, (_, index) => start + index * step);
    return times.map((time) => {
      const value = values.get(time);
      return {
        time,
        series: label(id, entry.metric),
        value: value !== undefined && Number.isFinite(value) ? value : null,
      };
    });
  });
export const readSnapshot = async (ctx: CommandContext, raw: unknown): Promise<Snapshot> => {
  const { range, section, timeRange } = inputSchema.parse(raw);
  await localOnly(ctx);
  const now = Math.floor(Date.now() / 1000);
  const bounds = timeRange ? periodBounds(timeRange, now * 1000) : undefined;
  if (timeRange && !bounds) throw new Error("Invalid monitoring range");
  const end = bounds ? bounds.to / 1000 : now;
  const start = bounds ? bounds.from / 1000 : end - windows[range];
  const step = (end - start) / historySteps(end - start, 60);
  const snapshot: Snapshot = {
    range: timeRange ?? range,
    section,
    queriedAt: now,
    start,
    end,
    connection: "unavailable",
    health: [],
    panels: [],
    checks: checks.map(([id, label]) => ({ id, label, state: "unknown", observedAt: null })),
  };
  let readiness: Awaited<ReturnType<typeof openMonitoring>>;
  try {
    readiness = await openMonitoring(ctx);
  } catch (error) {
    ctx.signal.throwIfAborted();
    snapshot.message = error instanceof MonitoringAccessError ? error.message : "Cloud monitoring is unavailable.";
    return snapshot;
  }
  snapshot.deployment = readiness.deployment;
  snapshot.connection = "connected";
  if (readiness.backends?.metrics === false) {
    snapshot.connection = "unavailable";
    snapshot.message = "Metrics query service is unavailable. No current observation is available.";
    return snapshot;
  }
  const degraded = Object.values(readiness.backends ?? {}).includes(false);
  if (degraded) snapshot.message = "A log or alert backend is unavailable. Available metrics are shown below.";
  const query = async (id: string, instant = false) => {
    const search = new URLSearchParams({
      view: id,
      ...(instant
        ? { time: String(id === "capacity" ? end : now) }
        : { start: String(start), end: String(end), step: String(step) }),
    });
    return resultSchema.parse(await readiness.query("/metrics", search)).data.result;
  };
  const selected = panelDefinitions.filter((panel) => visible[section].includes(panel.id));
  const healthQueries = section === "Charts" ? [] : ["health", "status", "observed"];
  const jobs = [...healthQueries, ...selected.map(({ id }) => id)];
  const results = new Map<string, Series>();
  // Limit each read to two in-flight requests. The host binds both requests to the same sign-in.
  let next = 0;
  await Promise.all(
    [0, 1].map(async () => {
      while (next < jobs.length) {
        const id = jobs[next++]!;
        try {
          results.set(id, await query(id, ["status", "observed", "capacity"].includes(id)));
        } catch {
          ctx.signal.throwIfAborted();
        }
      }
    }),
  );
  snapshot.panels = selected.map(
    (panel): Panel => ({
      ...panel,
      points: pointsFor(
        panel.id,
        results.get(panel.id) ?? [],
        panel.id === "errors" || panel.id === "latency" ? start + step : start,
        end,
        step,
      ),
      ...(!results.has(panel.id) ? { error: "Query unavailable" } : {}),
    }),
  );
  await readiness.assertCurrent();
  if (section === "Charts") return snapshot;
  snapshot.checks = checks.map(([id, label]) => {
    const observed = Number(results.get("observed")?.find(({ metric }) => metric.check === id)?.value?.[1]);
    return {
      id,
      label,
      state:
        id === "monitoring" && degraded
          ? "critical"
          : stateFor(results.get("status")?.find(({ metric }) => metric.check === id)?.value?.[1]),
      observedAt: id === "monitoring" && degraded ? readiness.queriedAt : validObserved(observed, now),
    };
  });
  for (const [id, check] of Object.entries(lanes)) {
    const points = healthSeverity(results.get("health") ?? [], id);
    // The Prometheus range sample summarizes the bin ending at its timestamp.
    for (let time = start; time < end; time += step)
      snapshot.health.push({
        check,
        start: time,
        end: Math.min(time + step, end),
        state: ["Healthy", "Unknown", "Warning", "Failing"][points.get(time + step) ?? 1] ?? "Unknown",
      });
  }
  return snapshot;
};

const validObserved = (observed: number, end: number) =>
  Number.isFinite(observed) && observed <= end ? observed : null;

// A check can change Prometheus labels on recovery. Merge the series and
// retain the worst severity for each bin, including overlapping observations.
function healthSeverity(series: Series, id: string) {
  const points = new Map<number, number>();
  for (const { metric, values } of series) {
    if (metric.check !== id) continue;
    for (const [time, value] of values ?? []) {
      points.set(time, Math.max(points.get(time) ?? 0, Number(value)));
    }
  }
  return points;
}
