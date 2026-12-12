import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { stopAndKillSurvivor } from "./client";

test("a runtime that survives stop is forcibly terminated", async () => {
  const child = spawn(process.execPath, [
    "-e",
    "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000);",
  ]);
  onTestFinished(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  });
  await once(child.stdout, "data");
  const exited = once(child, "exit");
  const errors = await stopAndKillSurvivor(child, async () => {
    // Windows terminates the child immediately on SIGTERM, so model a stop that fails before signaling it.
    if (process.platform !== "win32") {
      child.kill("SIGTERM");
      await Bun.sleep(100);
    }
    return [new Error("Timed out waiting for CLI process to exit after kill")];
  });
  expect(errors).toHaveLength(1);
  const [, signal] = await exited;
  expect(signal).toBe("SIGKILL");
});

test("a runtime that already exited is left alone", async () => {
  const child = spawn(process.execPath, ["-e", "process.exit(0)"]);
  await once(child, "exit");
  let killed = false;
  child.kill = () => {
    killed = true;
    return true;
  };
  await stopAndKillSurvivor(child, async () => []);
  expect(killed).toBe(false);
});
