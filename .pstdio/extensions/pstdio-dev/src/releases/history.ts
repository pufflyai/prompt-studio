import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { listReleases } from "../benchmarks/github";
import {
  CANDIDATE_LIMIT,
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
import type { HealthHistory } from "./types";

type Context = Pick<ExtensionContextBase, "process" | "extensionFiles">;
const HISTORY = "releases/history.json";
const PUBLICATIONS = "releases/publications.json";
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
  if (await files.exists(cache)) return JSON.parse(await files.readText(cache)) as TestCounts;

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
  await files.writeText(cache, JSON.stringify(result));
  return result;
};

const readRunEvidence = async (ctx: Context, completed: ReleaseJob[]) => {
  const counts = emptyCounts();
  const categories: TestCategoryCounts = {};
  const failedCategories: TestCategoryCounts = {};
  const errors: string[] = [];
  let reportedJobs = 0;
  let quarantined = 0;
  for (let offset = 0; offset < completed.length; offset += JOB_LOG_CONCURRENCY) {
    const batch = completed.slice(offset, offset + JOB_LOG_CONCURRENCY);
    const summaries = await Promise.all(
      batch.map(({ id, name }) =>
        readJobCounts(ctx, id).then(
          (counts) => ({ name, counts }),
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
      if (result.reports) reportedJobs++;
      for (const key of ["passed", "failed", "skipped", "reports"] as const) counts[key] += result[key];
      if (isQuarantineJob(name)) quarantined += result.passed + result.failed;
      const category = testJobCategory(name);
      categories[category] = (categories[category] ?? 0) + result.passed + result.failed + result.skipped;
      if (result.failed) failedCategories[category] = (failedCategories[category] ?? 0) + result.failed;
    }
  }
  counts.quarantined = quarantined;
  return { counts, categories, failedCategories, reportedJobs, errors };
};

const readRun = async (ctx: Context, run: ReleaseRun) => {
  const jobs = await listReleaseJobs(ctx, run);
  if (!releaseSelection(run, jobs).eligible) return;
  const selected = jobs.filter((job) => isTestJob(job.name) && job.conclusion !== "skipped");
  const completed = selected.filter((job) => job.status === "completed");
  const evidence = await readRunEvidence(ctx, completed);
  const started = Date.parse(run.run_started_at || run.created_at);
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
    runDurationSeconds:
      run.status === "completed" && Number.isFinite(started) && Number.isFinite(finished) && finished > started
        ? Math.round((finished - started) / 1000)
        : undefined,
    testJobs: selected.length,
    pendingJobs: selected.length - completed.length,
    failedJobs: jobs
      .filter((job) => ["failure", "timed_out", "cancelled"].includes(job.conclusion ?? ""))
      .map((job) => ({ name: job.name, url: job.html_url })),
    published: jobs.some((job) => /^publish(?:_nightly)?$/.test(job.name) && job.conclusion === "success"),
  };
};

const syncReleaseRuns = async (ctx: Context, changed: () => Promise<unknown>) => {
  const history = await readReleaseHistory(ctx);
  try {
    const runs = await listReleaseRuns(ctx);
    let candidates = 0;
    for (const run of runs) {
      if (candidates === CANDIDATE_LIMIT) break;
      const previous = history.runs.find((entry) => entry.id === run.id);
      if (
        previous?.status === "completed" &&
        run.status === "completed" &&
        previous.attempt === run.run_attempt &&
        !previous.errors.length &&
        // Completed jobs may legitimately have no runner summary.
        previous.pendingJobs === 0 &&
        previous.counts.quarantined !== undefined &&
        previous.categories !== undefined &&
        previous.failedCategories !== undefined
      ) {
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
                published: false,
                errors: [String(error)],
              },
        }),
      );
      const { next } = result;
      if (!next) continue;
      if (result.classified) candidates++;
      history.runs = [...history.runs.filter((entry) => entry.id !== run.id), next].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
      history.error = undefined;
      history.syncedAt = new Date().toISOString();
      await writeHealth(ctx, history);
      await changed();
    }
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
) => {
  const files = filesOf(ctx);
  const [runs, merges, publications] = await Promise.allSettled([
    syncReleaseRuns(ctx, changed),
    syncMergeTimeline(ctx, files).then(changed),
    syncPublications(ctx).then(changed),
  ]);
  if (runs.status === "rejected") throw runs.reason;
  if (merges.status === "rejected") throw merges.reason;
  if (publications.status === "rejected") throw publications.reason;
  return runs.value;
};
