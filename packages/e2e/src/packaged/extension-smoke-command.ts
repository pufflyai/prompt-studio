import { runTestCommand, TestCommandError } from "../scripts/run-test-command";

interface FailedSmokeReport {
  result?: unknown;
  exitCode?: unknown;
  checks?: { id?: unknown; status?: unknown; phase?: unknown; message?: unknown }[];
}

const requireOnlyBrowserSetupFailure = (error: TestCommandError) => {
  if (error.status !== 3 || error.signal) throw new Error("Unexpected extension smoke process exit.");
  let report: FailedSmokeReport | null;
  try {
    report = JSON.parse(error.stdout);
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
};

export const runSmokeCommand = async (...input: Parameters<typeof runTestCommand>) => {
  try {
    return await runTestCommand(...input);
  } catch (error) {
    if (error instanceof TestCommandError) requireOnlyBrowserSetupFailure(error);
    throw error;
  }
};
