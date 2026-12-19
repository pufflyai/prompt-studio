import { join } from "node:path";
import { runTestCommand, TestCommandError } from "../scripts/run-test-command";

interface FailedSmokeReport {
  host?: { version?: unknown };
  extension?: { id?: unknown; sourceHash?: unknown };
  browser?: { name?: unknown; version?: unknown };
  coverage?: { projectContext?: unknown; visited?: unknown; unexercised?: unknown; counts?: unknown };
  evidence?: { directory?: unknown; browserLog?: unknown; hostLog?: unknown };
  durations?: Record<string, unknown>;
  result?: unknown;
  exitCode?: unknown;
  checks?: { id?: unknown; status?: unknown; phase?: unknown; message?: unknown }[];
}

// Only report known check names and failure classes. Raw output may contain
// browser data or make a different failure look like a quarantined crash.
const smokeCheckIds = new Set([
  "setup",
  "install-check",
  "host-registration",
  "page-load",
  "webview-load",
  "runtime-diagnostics",
]);
const hasCompleteEvidence = (report: FailedSmokeReport, directory: string) => {
  const { coverage, evidence } = report;
  return (
    typeof report.host?.version === "string" &&
    !!report.host.version &&
    report.extension?.id === "test.smoke" &&
    typeof report.extension.sourceHash === "string" &&
    !!report.extension.sourceHash &&
    coverage?.projectContext === "scratch" &&
    Array.isArray(coverage.visited) &&
    Array.isArray(coverage.unexercised) &&
    !!coverage.counts &&
    typeof coverage.counts === "object" &&
    !Array.isArray(coverage.counts) &&
    ["setup", "host-setup", "install-check", "browser-setup"].every((key) =>
      Number.isFinite(report.durations?.[key]),
    ) &&
    evidence?.directory === directory &&
    evidence.hostLog === join(directory, "evidence/host.log") &&
    evidence.browserLog === join(directory, "evidence/browser.jsonl")
  );
};

// PS-1540 quarantines only this exact outcome: a complete exit-1 dashboard report whose
// sole failure is page-load past the unchanged 10000 ms readiness deadline.
const readinessMiss =
  /^(?:Error: )?Dashboard readiness deadline exceeded \(10000ms\) waiting for ((?:host registration|network idle|webview ready \([^()]+\)); pending: [^();]+)\.$/;
const readinessMissChecks: Record<string, string> = {
  "install-check": "passed",
  "host-registration": "passed",
  "page-load": "failed",
  "webview-load": "not-run",
  "runtime-diagnostics": "passed",
};
const onlyReadinessMiss = (error: TestCommandError, report: FailedSmokeReport | null) => {
  if (error.status !== 1 || error.signal || !report || report.result !== "failed" || report.exitCode !== 1) return;
  const directory = report.evidence?.directory;
  if (
    typeof directory !== "string" ||
    !hasCompleteEvidence(report, directory) ||
    report.browser?.name !== "chromium" ||
    typeof report.browser.version !== "string" ||
    !report.browser.version ||
    !Number.isFinite(report.durations?.dashboard) ||
    !Array.isArray(report.checks) ||
    report.checks.length !== Object.keys(readinessMissChecks).length ||
    Object.entries(readinessMissChecks).some(
      ([id, status]) => report.checks!.filter((check) => check?.id === id && check.status === status).length !== 1,
    )
  )
    return;
  const message = report.checks.find((check) => check.id === "page-load")!.message;
  return typeof message === "string" ? message.match(readinessMiss)?.[1] : undefined;
};

function unexpectedExit(error: TestCommandError) {
  const message = `Unexpected extension smoke process exit ${error.status} (signal ${error.signal ?? "none"}).`;
  let report: FailedSmokeReport | null;
  try {
    report = JSON.parse(error.stdout);
  } catch {
    return new Error(message);
  }
  const waiting = onlyReadinessMiss(error, report);
  if (waiting) {
    // Match the whole pending list so separate requests cannot satisfy one quarantine signature.
    const projectExtensionsOnly =
      /^network idle; pending: GET http:\/\/127\.0\.0\.1:\d+\/v1\/projects\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/extensions$/.test(
        waiting,
      );
    const detail = projectExtensionsOnly ? " (only project extensions GET pending)" : "";
    return new Error(
      `Extension smoke missed the 10000 ms dashboard readiness deadline after complete setup (exit 1, page-load only) waiting for ${waiting}.${detail}`,
    );
  }
  const failures = new Set<string>();
  if (Array.isArray(report?.checks)) {
    for (const check of report.checks) {
      if (check?.status !== "failed" || typeof check.id !== "string" || !smokeCheckIds.has(check.id)) continue;
      const deadline =
        typeof check.message === "string" && /^(?:Error: )?Dashboard readiness deadline exceeded\b/.test(check.message);
      failures.add(deadline ? `${check.id} (readiness deadline)` : check.id);
    }
  }
  return new Error(failures.size ? `${message} Failed checks: ${[...failures].join(", ")}.` : message);
}

const requireOnlyBrowserSetupFailure = (stdout: string) => {
  let report: FailedSmokeReport | null;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error("Extension smoke returned incomplete JSON on an unexpected exit.");
  }
  if (
    !report ||
    report.result !== "failed" ||
    report.exitCode !== 3 ||
    !Array.isArray(report.checks) ||
    report.checks.some((check) => !check || !["passed", "failed", "not-run"].includes(String(check.status)))
  )
    throw new Error("Extension smoke returned an incomplete failure report.");
  const failed = report.checks.filter((check) => check.status === "failed");
  if (
    failed.length !== 1 ||
    failed[0]!.id !== "setup" ||
    failed[0]!.phase !== "browser-setup" ||
    typeof failed[0]!.message !== "string"
  )
    // Keep the original error out of this failure: its long browser signature can
    // survive report truncation while a later cleanup or additional failure is lost.
    throw new Error("Extension smoke reported cleanup or additional failures; inspect its retained result.");
  return { message: failed[0]!.message, checks: report.checks, report };
};

// The terminal merges browser stderr with stdout. Classify only the completed
// --keep-home report, so truncated logs cannot hide cleanup or other failures.
export const earlySmokeExit = (stdout: string, directory: string) => {
  const { message, checks, report } = requireOnlyBrowserSetupFailure(stdout);
  if (!hasCompleteEvidence(report, directory))
    return new Error("Missing or incomplete retained extension smoke evidence.");
  if (
    checks.length === smokeCheckIds.size &&
    [...smokeCheckIds].every((id) => {
      const status = checks.find((check) => check.id === id)?.status;
      if (id === "setup") return status === "failed";
      return status === (id === "install-check" ? "passed" : "not-run");
    }) &&
    message.startsWith("launchPersistentContext:") &&
    message.includes("/chromium-1223/chrome-linux64/chrome") &&
    message.includes("Received signal 11 SI_KERNEL") &&
    message.includes("Possibly a General Protection Fault") &&
    message.includes("exitCode=null, signal=SIGSEGV")
  )
    return new Error("Chromium 1223 crashed before interruption: browser-setup SI_KERNEL SIGSEGV (exit 3)");
  return new Error("Smoke process failed during browser setup before reaching the held webview.");
};

export const runSmokeCommand = async (...input: Parameters<typeof runTestCommand>) => {
  try {
    return await runTestCommand(...input);
  } catch (error) {
    if (error instanceof TestCommandError) {
      if (error.status !== 3 || error.signal) throw unexpectedExit(error);
      requireOnlyBrowserSetupFailure(error.stdout);
    }
    throw error;
  }
};
