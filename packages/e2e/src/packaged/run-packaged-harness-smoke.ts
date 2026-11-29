import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runTestCommand } from "../scripts/run-test-command";

const args = process.argv.slice(2);
const upgrade = Boolean(args[1]);
const root = await mkdtemp(join(tmpdir(), "pstdio-harness-lanes-"));
const input = join(root, "upgrade-signals.json");
const output = resolve(import.meta.dir, "../../test-results/packaged-harness-quarantine.json");
const failures: unknown[] = [];
await rm(output, { force: true });
try {
  try {
    const result = await runTestCommand(
      process.execPath,
      [join(import.meta.dir, "packaged-harness-smoke.ts"), ...args],
      {
        env: { ...process.env, PSTDIO_HARNESS_UPGRADE_SIGNALS: input },
      },
    );
    process.stdout.write(result.stdout);
  } catch (error) {
    console.error(error);
    failures.push(error);
  }
  if (upgrade) {
    // Execute the recorded assertions in their own process, without rerunning the native workload.
    try {
      const result = await runTestCommand(
        process.execPath,
        [join(import.meta.dir, "packaged-harness-upgrade-quarantine.ts"), input, output],
        { env: process.env },
      );
      process.stdout.write(result.stdout);
    } catch (error) {
      console.error(error);
      failures.push(error);
    }
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
if (failures.length) process.exitCode = 1;
