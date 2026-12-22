export type WindowRange = "1h" | "24h" | "7d";
export type Section = "Overview" | "Sync" | "Storage" | "Infrastructure" | "Failures" | "Health" | "Charts";
export type State = "ok" | "warning" | "critical" | "unknown" | "not-configured" | "unsupported";
export interface Point {
  time: number;
  value: number | null;
  series: string;
}
export interface Interval {
  start: number;
  end: number;
  check: string;
  state: string;
}
export interface Panel {
  id: string;
  title: string;
  kind: "line" | "area" | "bar" | "capacity";
  unit: string;
  points: Point[];
  error?: string;
}
export function relayChartState({ id, points, error }: Pick<Panel, "id" | "points" | "error">) {
  if (error) return "error";
  // Failure counters can persist after the last failure and yield zero increases.
  if (points.some(({ value }) => value !== null && (id !== "errors" || value > 0))) return "chart";
  if (id === "latency") return "noRequests";
  if (id === "errors") return "noFailures";
  return "noObservations";
}

export interface Check {
  id: string;
  label: string;
  state: State;
  observedAt: number | null;
}
export interface FailureRow {
  timestamp: string;
  service: "relay" | "manager";
  code: string;
  cause?: string;
}
export interface Snapshot {
  deployment?: { id: string; managerOrigin: string };
  range: string;
  section: Section;
  queriedAt: number;
  start: number;
  end: number;
  connection: "connected" | "unavailable";
  message?: string;
  health: Interval[];
  panels: Panel[];
  checks: Check[];
}

export const relayHealthMaxAgeMs = 90_000;

export function relayHealth(snapshot?: Snapshot) {
  if (snapshot?.connection !== "connected" || Date.now() - snapshot.queriedAt * 1000 >= relayHealthMaxAgeMs) {
    return "unknown";
  }
  if (snapshot.checks.some(({ state }) => state === "critical")) return "critical";
  if (snapshot.checks.some(({ state }) => ["unknown", "not-configured", "unsupported"].includes(state))) {
    return "incomplete";
  }
  if (snapshot.checks.some(({ state }) => state === "warning")) return "warning";
  return "healthy";
}

export const checks = [
  ["http", "HTTP availability"],
  ["dns_tls", "DNS and TLS"],
  ["access", "Access renewal"],
  ["sync", "Encrypted sync"],
  ["blobs", "Blob integrity"],
  ["live", "Live delivery"],
  ["failures", "Service failures"],
  ["storage", "Storage quota"],
  ["cleanup", "Cleanup"],
  ["database", "Database"],
  ["infrastructure", "Resources and deployment"],
  ["backup", "Backup evidence"],
  ["monitoring", "Monitoring freshness"],
] as const;
export const windows = { "1h": 3600, "24h": 86400, "7d": 604800 };
export const lanes: Record<string, string> = {
  dns_tls: "DNS and TLS",
  failures: "Failures",
  cleanup: "Cleanup",
  monitoring: "Monitoring",
  http: "HTTP",
  access: "Access",
  sync: "Sync",
  blobs: "Blobs",
  live: "Live",
};
export const panelDefinitions = [
  { id: "latency", title: "Request latency", kind: "line", unit: "ms" },
  { id: "errors", title: "Request failures", kind: "bar", unit: "requests / bin" },
  { id: "storage", title: "Stored data · configured accounts", kind: "area", unit: "GiB" },
  { id: "cpu", title: "Relay CPU", kind: "line", unit: "% of one core" },
  { id: "memory", title: "Relay memory", kind: "line", unit: "MiB RSS" },
  { id: "resources", title: "CPU and memory · busiest instance", kind: "line", unit: "%" },
  { id: "cleanup", title: "Expired cleanup backlog", kind: "area", unit: "MiB" },
  { id: "live", title: "Live canary delivery", kind: "line", unit: "ms" },
  { id: "capacity", title: "Capacity and headroom", kind: "capacity", unit: "%" },
  { id: "ingestion", title: "Observation age", kind: "line", unit: "seconds" },
  { id: "sync", title: "Encrypted sync round trip", kind: "line", unit: "ms" },
  { id: "blobs", title: "Blob integrity round trip", kind: "line", unit: "ms" },
  { id: "tls", title: "TLS certificate lifetime", kind: "line", unit: "days" },
  { id: "deployments", title: "Observed relay builds", kind: "line", unit: "present" },
] as const;
export const visible: Record<Section, readonly string[]> = {
  Health: [],
  Charts: ["latency", "errors", "cpu", "memory"],
  Overview: ["latency", "errors", "storage", "cpu", "memory", "resources", "cleanup", "capacity"],
  Sync: ["sync", "live", "latency", "errors", "ingestion"],
  Storage: ["storage", "capacity", "blobs", "cleanup", "ingestion"],
  Infrastructure: ["cpu", "memory", "resources", "deployments", "tls", "capacity", "ingestion"],
  Failures: ["errors", "latency", "cleanup", "ingestion"],
};
