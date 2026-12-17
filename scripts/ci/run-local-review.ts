import { lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { startLocalReviewBuildCache } from "./local-review-build-cache";
import { reviewCapacity } from "./local-review-capacity";
import { cleanupReviewCompose } from "./local-review-compose";
import { localReviewEnvironment, readReviewSource } from "./local-review-source";
import { runCiChecks } from "./run-ci-checks";
import { writeCheckpoint } from "./write-checkpoint";

const localReviewTargetMs = 15 * 60 * 1000;
// Agents may remove their own run under /tmp; the per-user macOS temp folder is outside their reach.
// Elsewhere honor TMPDIR: cloud test runners and CI point it at their large disk, as /tmp may be a small memory volume.
const scratchRoot = join(process.platform === "darwin" ? "/tmp" : tmpdir(), "pstdio-local-review");

export const runLocalReview = async (
  root: string,
  { base, tests, list, desktopInCi }: ReturnType<typeof reviewOptions>,
) => {
  const started = Date.now();
  const source = readReviewSource(root, base, tests, desktopInCi);
  if (source.dirty)
    throw new Error(
      "Commit the candidate before test:review. Use focused package tests during development; no dirty source is certified.",
    );
  if (list) {
    console.log(JSON.stringify({ head: source.head, mergeBase: source.mergeBase, ...source.plan }, null, 2));
    return 0;
  }
  if (process.platform === "win32")
    throw new Error("Local review isolation currently supports macOS and Linux; use isolated CI on Windows.");
  await mkdir(scratchRoot, { mode: 0o700, recursive: true });
  const owner = await lstat(scratchRoot);
  if (!owner.isDirectory() || owner.uid !== process.getuid?.() || (owner.mode & 0o022) !== 0) {
    throw new Error(
      `Local review needs a directory owned by the current user without shared write access: ${scratchRoot}`,
    );
  }
  const directory = await mkdtemp(join(scratchRoot, "run-"));
  const checkout = join(directory, "source");
  const reportPath = join(root, "test-results", "local-review", `${basename(directory)}.json`);
  const reportDirectory = resolve(reportPath, "..");
  const controller = new AbortController();
  const interrupt = () => controller.abort("interrupted");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const timer = setTimeout(
    () => console.warn("Local review exceeded the 15-minute target; continuing every selected check to completion."),
    Math.max(0, localReviewTargetMs - (Date.now() - started)),
  );
  const phases: { id: string; elapsedMs: number; outcome: string; results: unknown; command: string[] }[] = [];
  let capacityBlocker: string | undefined;
  let capacityTimer: ReturnType<typeof setInterval> | undefined;
  let fixtureParent: string | undefined;
  let error: string | undefined;
  let complete = false;
  let buildCache: ReturnType<typeof startLocalReviewBuildCache> | undefined;
  let composeCleanup: Awaited<ReturnType<typeof cleanupReviewCompose>> = [];
  const env = { ...localReviewEnvironment(directory), BUN_FEATURE_FLAG_NO_ORPHANS: "1" };
  const run = async (id: string, command: string[], cwd: string) => {
    const phaseStart = Date.now();
    const result = await runCiChecks([{ id, command, cwd }], {
      priority: "P0",
      concurrency: 1,
      env: { ...env, PSTDIO_LOCAL_REVIEW_FIXTURES: fixtureParent },
      signal: controller.signal,
      cleanupOnExit: true,
      logDirectory: join(directory, "logs", id),
    });
    if (result.results[0]?.storageError || (id === "validation" && result.results[0]?.exitCode === 73))
      capacityBlocker ??= `${id} reported ENOSPC. Inspect the phase log, free space and resume unfinished work.`;
    phases.push({ id, command, elapsedMs: Date.now() - phaseStart, ...result });
    save();
    if (result.outcome !== "success") {
      const failure = result.results[0]?.storageDiagnostic
        ? "failed. Output mentioned ENOSPC. Check logs for disk or watcher limits before resuming."
        : "failed";
      throw new Error(`${id}: ${controller.signal.aborted ? controller.signal.reason : failure}`);
    }
  };
  const outcome = () => {
    if (capacityBlocker) return "insufficient_capacity";
    if (complete) return "local_passed";
    if (controller.signal.aborted) return "interrupted";
    if (error) return "failed";
    return "incomplete";
  };
  const report = () => ({
    head: source.head,
    mergeBase: source.mergeBase,
    startedAt: new Date(started).toISOString(),
    elapsedMs: Date.now() - started,
    targetMs: localReviewTargetMs,
    exceededTarget: Date.now() - started > localReviewTargetMs,
    outcome: outcome(),
    reason: capacityBlocker ?? controller.signal.reason ?? error,
    error,
    directory,
    source: checkout,
    fixtureParent,
    plan: source.plan,
    phases,
    composeCleanup,
    buildCache: buildCache && {
      directory: buildCache.directory,
      ...buildCache.statistics,
      unavailable: buildCache.error,
    },
    requiredCi:
      "Latest-head ci_passed and any explicitly required exceptional checks; deferred inventory does not request release-scale validation. Local results describe their actual host and do not certify Linux CI.",
  });
  const save = () => writeCheckpoint(reportPath, JSON.stringify(report(), null, 2));
  const cleanupFixtures = async () => {
    // The worker can be killed while still removing prepared dependencies.
    try {
      if (fixtureParent) await rm(fixtureParent, { recursive: true, force: true });
    } catch (caught) {
      complete = false;
      error = [error, String(caught)].filter(Boolean).join(" / ");
      console.error(error);
    }
  };
  const saveFinal = () => {
    try {
      save();
    } catch (caught) {
      complete = false;
      error = [error, String(caught)].filter(Boolean).join(" / ");
      if ((caught as NodeJS.ErrnoException).code === "ENOSPC")
        capacityBlocker ??= "Report volume full. Free space and resume unfinished work.";
      const fallback = join(directory, "review.json");
      console.error(`Could not save ${reportPath}: ${error}`);
      try {
        writeCheckpoint(fallback, JSON.stringify(report(), null, 2));
        console.error(`Recovery report: ${fallback}`);
      } catch (failure) {
        const { plan: _plan, ...summary } = report();
        console.error(`Recovery write failed: ${failure}. Use --list for the plan.\n${JSON.stringify(summary)}`);
      }
      return false;
    }
    return true;
  };
  console.log(`Local review ${source.head}\nReport: ${reportPath}\nDisposable checkout: ${checkout}`);
  if (source.plan.desktopCiFiles.length)
    console.log(
      `GitHub CI evidence required for ${source.plan.desktopCiFiles.length} desktop test files listed in the plan.`,
    );
  try {
    await mkdir(reportDirectory, { recursive: true });
    const check = reviewCapacity(
      directory,
      reportDirectory,
      source.plan.testPlan.setup.filter((step) => step.kind === "extension-fixtures").length,
      Buffer.byteLength(JSON.stringify(report(), null, 2)),
    );
    capacityBlocker = check(true);
    if (capacityBlocker) throw new Error(capacityBlocker);
    save();
    capacityTimer = setInterval(() => {
      if (controller.signal.aborted) return;
      try {
        capacityBlocker = check(false);
        if (capacityBlocker) controller.abort(capacityBlocker);
      } catch (caught) {
        controller.abort(String(caught));
      }
    }, 1000);
    // This scratch clone is not an implementation workspace and runs no workspace hooks.
    await run("snapshot", ["git", "clone", "--shared", "--no-checkout", "--quiet", root, checkout], root);
    await run("checkout", ["git", "checkout", "--detach", source.head], checkout);
    await run("install", ["bun", "install", "--frozen-lockfile", "--concurrent-scripts", "1"], checkout);
    fixtureParent = await mkdtemp(join(tmpdir(), "pstdio-review-fixtures-"));
    save();
    buildCache = startLocalReviewBuildCache(root);
    if (buildCache.error) console.warn(`Build cache unavailable; building normally: ${buildCache.error}`);
    await run(
      "validation",
      [
        "bun",
        "--no-orphans",
        "scripts/ci/local-review-worker.ts",
        "--base",
        source.mergeBase,
        ...(buildCache.server ? ["--build-cache", buildCache.server.url.origin] : []),
        ...tests.flatMap((file) => ["--test", file]),
        ...(desktopInCi ? ["--desktop-in-ci"] : []),
        "--report",
        join(directory, "checks.json"),
      ],
      checkout,
    );
    complete = !controller.signal.aborted;
  } catch (caught) {
    error = String(caught);
    if ((caught as NodeJS.ErrnoException).code === "ENOSPC")
      capacityBlocker ??= "Disk full. Free space and resume unfinished work.";
    console.error(capacityBlocker ?? error);
  } finally {
    clearInterval(capacityTimer);
    await buildCache?.server?.stop(true);
    try {
      composeCleanup = await cleanupReviewCompose(directory);
      if (composeCleanup.some((entry) => entry.outcome !== "success")) {
        complete = false;
        error = "Owned Compose cleanup failed";
      }
    } catch (caught) {
      complete = false;
      error = String(caught);
      console.error(error);
    }
    await cleanupFixtures();
    clearTimeout(timer);
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
  if (!saveFinal()) return 1;
  console.log(`Local review ${complete ? "passed" : "unfinished"}: ${reportPath}`);
  // Keep the private checkout, logs and traces as evidence, including after interruption.
  // Cleanup only targets owned processes; no shared stack or cache is removed.
  return complete ? 0 : 1;
};

export const reviewOptions = (args: string[]) => {
  let base = "origin/main";
  let list = false;
  let desktopInCi = false;
  const tests: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--") continue;
    if (arg === "--list") {
      list = true;
      continue;
    }
    if (arg === "--desktop-in-ci") {
      desktopInCi = true;
      continue;
    }
    if (arg !== "--base" && arg !== "--test") throw new Error(`Unknown option: ${arg}`);
    const value = args[++index];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${arg}`);
    if (arg === "--base") base = value;
    else tests.push(value);
  }
  return { base, list, tests, desktopInCi };
};

if (import.meta.main) {
  try {
    process.exitCode = await runLocalReview(resolve(import.meta.dir, "../.."), reviewOptions(process.argv.slice(2)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOSPC")
      console.error("Insufficient disk space. Free space before restarting local review.");
    console.error(String(error));
    process.exitCode = 1;
  }
}
