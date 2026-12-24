import { isTestJob, TEST_CATEGORIES, type TestCategory, testJobCategory } from "./test-counts";
import type { ReleaseHealth } from "./types";

/**
 * Estimated agentic hours to fix one failing test, by test category. An agent reproduces,
 * diagnoses, fixes and verifies in parallel with CI, so these are far below human estimates.
 * Quarantine and performance failures do not block a release, so they cost nothing here.
 */
export const AGENTIC_HOURS_PER_FAILURE: Record<TestCategory, number> = {
  "end-to-end": 0.75,
  components: 0.5,
  backend: 0.5,
  packages: 0.25,
  harness: 0.5,
  performance: 0,
  quarantine: 0,
};
/** Used when a run was cached before failures were recorded by category. */
export const FALLBACK_HOURS_PER_FAILURE = 0.6;

export type EtaGrouping = "run" | "hour" | "day" | "week" | "month";

export interface EtaBreakdown {
  category: TestCategory;
  failed: number;
  hours: number;
}

export interface ReleaseEta {
  run: ReleaseHealth;
  /** Distinct failed jobs. Missing evidence cannot establish zero blockers. */
  blocking?: number;
  withoutFailures: number | null;
  partial: boolean;
  hours: number;
  breakdown: EtaBreakdown[];
  estimated: boolean;
}

const summaryGate = /(?:^| \/ )(?:validation_results|(?:macos_|windows_|production_)?ci_passed|certify)$/;

const postRelease = /^(?:benchmarks|nightly_prune|version_pr)(?: \/ |$)/;

const blockingJobs = (run: ReleaseHealth) => {
  const failed = run.failedJobs.filter(
    ({ name }) => AGENTIC_HOURS_PER_FAILURE[testJobCategory(name)] > 0 && !postRelease.test(name),
  );
  // A canceled setup with failed verification gates still blocks. Older snapshots did not
  // distinguish cancellations across a whole matrix from independent failures.
  if (
    run.conclusion === "cancelled" &&
    !failed.some((job) => job.conclusion === "failure" || job.conclusion === "timed_out")
  )
    return [];
  const causes = failed.filter(({ name }) => !summaryGate.test(name));
  return causes.length ? causes : failed.slice(0, 1);
};

export const releaseEta = (run: ReleaseHealth): ReleaseEta => {
  // Cached failures establish candidacy, but cannot count against an unverified rerun.
  const hasJobEvidence = run.published !== null;
  const blockers = hasJobEvidence ? blockingJobs(run) : [];
  const partial =
    run.status !== "completed" ||
    run.pendingJobs > 0 ||
    run.reportedJobs < run.testJobs ||
    run.errors.length > 0 ||
    (run.conclusion === "cancelled" && !blockers.length);
  const clean = !partial && (run.conclusion === "success" || run.published) && run.counts.reports > 0;
  const blocking = blockers.length || (clean ? 0 : undefined);
  const withoutFailures = hasJobEvidence
    ? blockers.filter((job) => job.failedTests === 0 || !isTestJob(job.name)).length
    : null;
  const attributed = run.evidenceVersion !== undefined || !blockers.length;
  const breakdown = TEST_CATEGORIES.flatMap(({ id }) => {
    const count = attributed
      ? blockers.filter((job) => testJobCategory(job.name) === id).reduce((sum, job) => sum + (job.failedTests ?? 0), 0)
      : (run.failedCategories?.[id] ?? 0);
    return count ? [{ category: id, failed: count, hours: count * AGENTIC_HOURS_PER_FAILURE[id] }] : [];
  });
  const hours =
    attributed || run.failedCategories
      ? breakdown.reduce((sum, item) => sum + item.hours, 0)
      : run.counts.failed * FALLBACK_HOURS_PER_FAILURE;
  return { run, blocking, withoutFailures, partial, hours, breakdown, estimated: !run.failedCategories };
};

const pad = (value: number) => String(value).padStart(2, "0");
const DAY_MS = 86_400_000;

/** Bucket key in UTC for a run's creation time. */
export const etaBucket = (createdAt: string, grouping: EtaGrouping, id: number) => {
  const time = new Date(createdAt);
  const day = createdAt.slice(0, 10);
  if (grouping === "run") return `${createdAt}#${id}`;
  if (grouping === "hour") return `${day}T${pad(time.getUTCHours())}:00Z`;
  if (grouping === "day") return day;
  if (grouping === "month") return `${day.slice(0, 7)}-01`;
  const monday = new Date(Date.parse(day) - ((time.getUTCDay() + 6) % 7) * DAY_MS);
  return monday.toISOString().slice(0, 10);
};

export interface EtaPoint {
  key: string;
  /** The latest candidate in the bucket: the ETA describes the state of the branch, not a sum. */
  latest: ReleaseEta;
  peak: ReleaseEta;
  runs: number;
}

// A build-only nightly must not replace the most recent production validation.
export const etaSeries = (runs: ReleaseHealth[], grouping: EtaGrouping) => {
  const candidates = runs.filter((run) => {
    if (run.conclusion === "cancelled" && !blockingJobs(run).length) return false;
    return run.production || run.testJobs || run.counts.reports || blockingJobs(run).length > 0;
  });
  const buckets = new Map<string, EtaPoint>();
  for (const run of [...candidates].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = etaBucket(run.createdAt, grouping, run.id);
    const current = buckets.get(key);
    const latest = releaseEta(run);
    const peak = current && (current.peak.blocking ?? -1) > (latest.blocking ?? -1) ? current.peak : latest;
    buckets.set(key, { key, latest, peak, runs: (current?.runs ?? 0) + 1 });
  }
  return [...buckets.values()];
};

export const blockerLabel = ({ run, blocking, partial }: ReleaseEta) => {
  if (blocking === undefined) return run.status === "completed" ? "Unknown" : "Pending";
  const label = `${blocking} blocking ${blocking === 1 ? "job" : "jobs"}`;
  return partial ? `${label} so far` : label;
};

export const repairLabel = (eta: ReleaseEta) => {
  if (eta.hours) return formatHours(eta.hours);
  return eta.blocking === 0 ? "0h" : "Unknown";
};

export const formatEtaKey = (key: string, grouping: EtaGrouping) => {
  const iso = key.split("#")[0]!;
  const dateOnly = grouping === "day" || grouping === "week" || grouping === "month";
  const date = new Date(dateOnly ? `${iso}T00:00:00Z` : iso);
  let options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };
  if (grouping === "month") options = { month: "short", year: "numeric", timeZone: "UTC" };
  else if (!dateOnly) options = { ...options, hour: "2-digit", minute: "2-digit" };
  const label = date.toLocaleString(undefined, options);
  return grouping === "week" ? `Week of ${label}` : label;
};

export const formatHours = (hours: number) => {
  if (hours === 0) return "0h";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  return `${Number(hours.toFixed(1)).toLocaleString()}h`;
};
