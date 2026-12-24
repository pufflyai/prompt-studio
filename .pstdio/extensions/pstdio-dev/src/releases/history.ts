import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { listReleases } from "../benchmarks/github";
import {
  CANDIDATE_LIMIT,
  getReleaseRun,
  listReleaseJobs,
  listReleaseRuns,
  type ReleaseJob,
  type ReleaseRun,
  releaseSelection,
} from "./github";
import { readMergeTimeline, syncMergeTimeline } from "./pull-request-merges";
import {
  countTests,
  emptyCounts,
  isQuarantineJob,
  isTestJob,
  type TestCategoryCounts,
  type TestCounts,
  testJobCategory,
} from "./test-counts";
import type { HealthHistory, ReleaseHealth } from "./types";

type Context = Pick<ExtensionContextBase, "process" | "extensionFiles">;
const HISTORY = "releases/history.json";
const PUBLICATIONS = "releases/publications.json";
const EVIDENCE_VERSION = 2;
const BACKFILL_LIMIT = 3;
const JOB_LOG_CONCURRENCY = 4;
const filesOf = (ctx: Context) => {
  if (!ctx.extensionFiles) throw new Error("Release history needs a project.");
  return ctx.extensionFiles;
};
const readReleaseHistory = async (ctx: Context) => {
  const files = filesOf(ctx);
  const history: HealthHistory = (await files.exists(HISTORY))
    ? JSON.parse(await files.readText(HISTORY))
    : { runs: [] };
  for (const run of history.runs) {
    if (run.errors.length && !run.testJobs && !run.published) run.published = null;
  }
  return history;
};

export const readHealth = async (ctx: Context) => {
  const [history, merges, publications] = await Promise.all([
    readReleaseHistory(ctx),
    readMergeTimeline(filesOf(ctx)),
    readPublications(ctx),
  ]);
  return {
    ...history,
    pullRequestMerges: merges.days ?? history.pullRequestMerges,
    pullRequestMergesDaily: merges.allDays ?? history.pullRequestMerges,
    pullRequestMergesWeekly: merges.weeks,
    pullRequestMergesHourly: merges.hours,
    pullRequestMergesError: merges.error,
    mergeThemes: merges.mergeThemes,
    mergeThemesError: merges.mergeThemesError,
    bugFailurePatterns: merges.bugFailurePatterns,
    bugFailurePatternsError: merges.bugFailurePatternsError,
    bugOriginCoverage: merges.bugOriginCoverage,
    ...publications,
  };
};
const writeHealth = (ctx: Context, value: HealthHistory) => filesOf(ctx).writeText(HISTORY, JSON.stringify(value));

type PublicationCache = Pick<HealthHistory, "publications" | "publicationsError">;
const readPublications = async (ctx: Context) => {
  const files = filesOf(ctx);
  return (await files.exists(PUBLICATIONS)) ? (JSON.parse(await files.readText(PUBLICATIONS)) as PublicationCache) : {};
};

const syncPublications = async (ctx: Context) => {
  const result = await listReleases(ctx).then(
    (releases) => ({
      publications: releases
        .filter(({ tag }) => tag.startsWith("pstdio@"))
        .map(({ tag, publishedAt }) => ({ tag, publishedAt }))
        .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt)),
    }),
    async (error: unknown) => ({ ...(await readPublications(ctx)), publicationsError: String(error) }),
  );
  await filesOf(ctx).writeText(PUBLICATIONS, JSON.stringify(result));
};

const readJobCounts = async (ctx: Context, jobId: number) => {
  const cache = `releases/jobs/${jobId}.json`;
  const files = filesOf(ctx);
  if (await files.exists(cache)) {
    const cached = JSON.parse(await files.readText(cache)) as TestCounts;
    if (cached.reports) return cached;
  }

  // Summarize outside the host so dependency logs never fill its bounded process output.
  const { stdout } = await ctx.process.runOrThrow({
    command: [
      "bun",
      "-e",
      `
        const child = Bun.spawn(["gh", "api", "--allow-escape-sequences", "repos/{owner}/{repo}/actions/jobs/${jobId}/logs"], { stdout: "pipe", stderr: "pipe" });
        const [log, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        if (code !== 0) { console.error(error); process.exit(code); }
        console.log(JSON.stringify((${countTests.toString()})(log)));
      `,
    ],
  });
  const result = JSON.parse(stdout) as TestCounts;
  if (result.reports) await files.writeText(cache, JSON.stringify(result));
  return result;
};

const readRunEvidence = async (ctx: Context, completed: ReleaseJob[]) => {
  const counts = emptyCounts();
  const categories: TestCategoryCounts = {};
  const failedCategories: TestCategoryCounts = {};
  const errors: string[] = [];
  const failures = new Map<number, number>();
  let reportedJobs = 0;
  let quarantined = 0;
  for (let offset = 0; offset < completed.length; offset += JOB_LOG_CONCURRENCY) {
    const batch = completed.slice(offset, offset + JOB_LOG_CONCURRENCY);
    const summaries = await Promise.all(
      batch.map(({ id, name }) =>
        readJobCounts(ctx, id).then(
          (counts) => ({ id, name, counts }),
          (reason: unknown) => ({ error: `${name}: ${String(reason)}` }),
        ),
      ),
    );
    for (const summary of summaries) {
      if ("error" in summary) {
        errors.push(summary.error);
        continue;
      }
      const { name, counts: result } = summary;
      failures.set(summary.id, result.failed);
      if (result.reports) reportedJobs++;
      for (const key of ["passed", "failed", "skipped", "reports"] as const) counts[key] += result[key];
      if (isQuarantineJob(name)) quarantined += result.passed + result.failed;
      const category = testJobCategory(name);
      categories[category] = (categories[category] ?? 0) + result.passed + result.failed + result.skipped;
      if (result.failed) failedCategories[category] = (failedCategories[category] ?? 0) + result.failed;
    }
  }
  counts.quarantined = quarantined;
  return { counts, categories, failedCategories, reportedJobs, errors, failures };
};

const readRun = async (ctx: Context, run: ReleaseRun) => {
  const jobs = await listReleaseJobs(ctx, run);
  if (!releaseSelection(run, jobs).eligible) return;
  const selected = jobs.filter((job) => isTestJob(job.name) && job.conclusion !== "skipped");
  const completed = selected.filter((job) => job.status === "completed");
  const { failures, ...evidence } = await readRunEvidence(ctx, completed);
  // The rerun start omits the original build and tests. Include queue time and earlier attempts.
  const started = Date.parse(run.created_at);
  const finished = Date.parse(run.updated_at);
  return {
    id: run.id,
    attempt: run.run_attempt,
    createdAt: run.created_at,
    sha: run.head_sha,
    url: run.html_url,
    title: run.display_title,
    status: run.status,
    conclusion: run.conclusion,
    ...evidence,
    evidenceVersion: EVIDENCE_VERSION,
    production:
      jobs.some((job) => /^production(?:_unchanged)? \//.test(job.name) && job.conclusion !== "skipped") ||
      (run.status !== "completed" &&
        (run.event === "push" ||
          /^Release Packages · (stable|verify)\b/.test(run.display_title) ||
          jobs.some((job) => job.name === "prepare_patch" && job.conclusion !== "skipped"))),
    runDurationSeconds:
      run.status === "completed" && Number.isFinite(started) && Number.isFinite(finished) && finished > started
        ? Math.round((finished - started) / 1000)
        : undefined,
    testJobs: selected.length,
    pendingJobs: selected.length - completed.length,
    failedJobs: jobs
      .filter((job) => ["failure", "timed_out", "cancelled"].includes(job.conclusion ?? ""))
      .map((job) => ({
        name: job.name,
        url: job.html_url,
        conclusion: job.conclusion!,
        failedTests: failures.get(job.id),
      })),
    published: jobs.some((job) => /^publish(?:_nightly)?$/.test(job.name) && job.conclusion === "success"),
  };
};

const needsBackfill = (previous: ReleaseHealth) =>
  previous.status !== "completed" ||
  previous.pendingJobs > 0 ||
  previous.reportedJobs < previous.testJobs ||
  previous.errors.length > 0 ||
  (previous.evidenceVersion !== EVIDENCE_VERSION &&
    previous.failedJobs.some((job) => job.name.includes("windows_native_contracts")));

// Share one recovery budget across listed and older snapshots. Try the least recently
// attempted first so permanent failures cannot starve the rest of the 30-day window.
const olderRuns = async function* (ctx: Context, runs: ReleaseRun[], history: HealthHistory, scanned: Set<number>) {
  const cutoff = Date.parse(runs[0]?.created_at ?? "") - 30 * 86_400_000;
  const listed = new Map(runs.map((run) => [run.id, run]));
  const pending = history.runs
    .filter((run) => !scanned.has(run.id) && Date.parse(run.createdAt) >= cutoff && needsBackfill(run))
    .reverse()
    .sort((a, b) => (a.backfillAt ?? 0) - (b.backfillAt ?? 0));
  for (const previous of pending.slice(0, BACKFILL_LIMIT)) {
    previous.backfillAt = Date.now();
    try {
      yield listed.get(previous.id) ?? (await getReleaseRun(ctx, String(previous.id)));
    } catch (error) {
      previous.errors = [`Could not refresh run ${previous.id}. ${String(error)}`];
    }
  }
};

const canReuse = (run: ReleaseRun, previous?: ReleaseHealth) =>
  previous?.status === "completed" &&
  run.status === "completed" &&
  previous.attempt === run.run_attempt &&
  previous.evidenceVersion === EVIDENCE_VERSION &&
  !needsBackfill(previous);

const syncReleaseRuns = async (ctx: Context, changed: () => Promise<unknown>) => {
  const history = await readReleaseHistory(ctx);
  try {
    const runs = await listReleaseRuns(ctx);
    let candidates = 0;
    const scanned = new Set<number>();
    const scan = async function* () {
      for (const run of runs) {
        if (candidates >= CANDIDATE_LIMIT) break;
        scanned.add(run.id);
        yield run;
      }
      yield* olderRuns(ctx, runs, history, scanned);
    };
    for await (const run of scan()) {
      const previous = history.runs.find((entry) => entry.id === run.id);
      if (canReuse(run, previous)) {
        candidates++;
        continue;
      }
      const result = await readRun(ctx, run).then(
        (next) => ({ next, classified: true }),
        (error: unknown) => ({
          classified: false,
          next: previous
            ? {
                ...previous,
                published:
                  previous.attempt === run.run_attempt && previous.status === "completed" ? previous.published : null,
                errors: [
                  `Could not refresh attempt ${run.run_attempt}; showing cached attempt ${previous.attempt}: ${String(error)}`,
                ],
              }
            : {
                id: run.id,
                attempt: run.run_attempt,
                createdAt: run.created_at,
                sha: run.head_sha,
                url: run.html_url,
                title: run.display_title,
                status: run.status,
                conclusion: run.conclusion,
                counts: emptyCounts(),
                categories: {},
                testJobs: 0,
                reportedJobs: 0,
                pendingJobs: 0,
                failedJobs: [],
                published: null,
                errors: [String(error)],
              },
        }),
      );
      const next: ReleaseHealth | undefined = result.next;
      if (!next) {
        if (previous?.errors.length && !previous.testJobs && !previous.published)
          history.runs = history.runs.filter((entry) => entry.id !== run.id);
        continue;
      }
      if (!scanned.has(run.id) && needsBackfill(next)) next.backfillAt = previous?.backfillAt;
      if (result.classified) candidates++;
      history.runs = [...history.runs.filter((entry) => entry.id !== run.id), next].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );

      await writeHealth(ctx, history);
      await changed();
    }
    history.syncedAt = new Date().toISOString();
    history.error = undefined;
    await writeHealth(ctx, history);
    await changed();
  } catch (error) {
    history.error = String(error);
    await writeHealth(ctx, history);
    await changed();
    throw error;
  }
  return { runs: history.runs.length };
};

export const syncHealth = async (
  ctx: Context & Pick<ExtensionContextBase, "commands">,
  changed: () => Promise<unknown>,
  releasesOnly = false,
) => {
  const files = filesOf(ctx);
  const [runs, merges, publications] = await Promise.allSettled([
    syncReleaseRuns(ctx, changed),
    releasesOnly ? undefined : syncMergeTimeline(ctx, files).then(changed),
    syncPublications(ctx).then(changed),
  ]);
  if (runs.status === "rejected") throw runs.reason;
  if (merges.status === "rejected") throw merges.reason;
  if (publications.status === "rejected") throw publications.reason;
  return runs.value;
};
