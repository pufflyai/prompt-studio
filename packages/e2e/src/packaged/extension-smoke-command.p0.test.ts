import { expect, test } from "bun:test";
import { runSmokeCommand } from "./extension-smoke-command";

const smoke = (exit: number, output: string) =>
  runSmokeCommand(process.execPath, ["-e", `console.log(process.argv.at(-1)); process.exit(${exit})`, output], {});

test("unexpected smoke exits identify the failing dashboard check without copying its output", async () => {
  const report = {
    result: "failed",
    exitCode: 1,
    checks: [
      { id: "host-registration", status: "passed" },
      { id: "page-load", status: "failed", message: "Dashboard readiness deadline exceeded (10000ms). private detail" },
    ],
  };
  await expect(smoke(1, JSON.stringify(report))).rejects.toThrow(
    /^Unexpected extension smoke process exit 1 \(signal none\)\. Failed checks: page-load \(readiness deadline\)\.$/,
  );
  await expect(smoke(1, "private detail")).rejects.toThrow(
    /^Unexpected extension smoke process exit 1 \(signal none\)\.$/,
  );
});

test("only an isolated browser setup failure retains the original quarantine signature", async () => {
  const failure = { id: "setup", phase: "browser-setup", status: "failed", message: "Received signal 11 SI_KERNEL" };
  const report = { result: "failed", exitCode: 3, checks: [failure] };
  await expect(smoke(3, JSON.stringify(report))).rejects.toThrow("Received signal 11 SI_KERNEL");
  report.checks.push({ ...failure, phase: "cleanup" });
  await expect(smoke(3, JSON.stringify(report))).rejects.toThrow(
    /^Extension smoke reported cleanup or additional failures;/,
  );
});
