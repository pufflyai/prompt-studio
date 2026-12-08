import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { TEST_TIMEOUT } from "../cli/timeouts";
import { logTestPhase } from "../scripts/log-test-phase";
import { buildBinary, PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { lifecycleQuarantineCase } from "./runtime-lifecycle-quarantine.fixture";
import {
  assertAuthenticatedReady,
  children,
  cleanup,
  createRuntimeEnv,
  createRuntimeHome,
  readDescriptor,
  runAutomationQuit,
  runBinary,
  runBinaryAsync,
  waitForDescriptor,
  waitForOwner,
} from "./runtime-lifecycle-scenario.fixture";

const BUILD_TIMEOUT = 180_000;
const quarantine = lifecycleQuarantineCase();

beforeAll(() => {
  buildBinary();
}, BUILD_TIMEOUT);

afterEach(async () => {
  try {
    await quarantine.drain();
  } finally {
    cleanup();
  }
}, quarantine.cleanupTimeout);

describe("packaged runtime lifecycle", () => {
  test(
    "shows readable automation activity and protects it until quit is confirmed",
    () => quarantine.run(runAutomationQuit),
    TEST_TIMEOUT,
  );

  test(
    "starts a detached port-zero runtime, reuses it, and closes it cleanly",
    async () => {
      const home = createRuntimeHome();
      const env = createRuntimeEnv(home);
      const descriptorPath = join(home, "runtime.json");

      runBinary(["serve"], home, env);
      const started = await waitForDescriptor(descriptorPath);
      expect(started.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(started.ownerType).toBe("persistent");
      await assertAuthenticatedReady(started);

      runBinary(["serve"], home, env);
      expect(readDescriptor(descriptorPath)).toMatchObject({
        instanceId: started.instanceId,
        ownerType: "persistent",
        pid: started.pid,
      });

      runBinary(["close"], home, env);
      expect(existsSync(descriptorPath)).toBe(false);
    },
    TEST_TIMEOUT,
  );

  test(
    "promotes a desktop runtime without replacing its process identity",
    async () => {
      const home = createRuntimeHome();
      const env = createRuntimeEnv(home);
      const descriptorPath = join(home, "runtime.json");
      logTestPhase("launch owned desktop runtime");
      const child = spawn(PACKAGED_BINARY_PATH, ["serve", "--foreground", "--owner", "desktop", "--port", "0"], {
        cwd: home,
        env,
        stdio: "ignore",
      });
      children.push(child);
      const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));

      const desktop = await waitForOwner(descriptorPath, child);
      expect(desktop.ownerType).toBe("desktop");

      runBinary(["serve"], home, env);
      expect(readDescriptor(descriptorPath)).toMatchObject({
        instanceId: desktop.instanceId,
        ownerType: "persistent",
        pid: desktop.pid,
      });

      await runBinaryAsync(["close"], home, env);
      expect(await exited).toBe(0);
      expect(existsSync(descriptorPath)).toBe(false);
    },
    TEST_TIMEOUT,
  );

  test(
    "finishes a first start that was stopped while it unpacked its database",
    async () => {
      const home = createRuntimeHome();
      const env = createRuntimeEnv(home);
      const descriptorPath = join(home, "runtime.json");
      const startRuntime = () => {
        logTestPhase("launch runtime during owner replacement");
        const child = spawn(PACKAGED_BINARY_PATH, ["serve", "--foreground", "--owner", "persistent", "--port", "0"], {
          cwd: home,
          env,
          stdio: "ignore",
        });
        children.push(child);
        return child;
      };
      // Wait for database payload, including the staged engine target. Ownership metadata
      // is written before unpacking starts and must not trigger the interruption.
      const writesDatabase = () =>
        readdirSync(home, { recursive: true }).some((entry) =>
          /^pstdio\.db(?:\.staging[\\/]target)?(?:\.restoring)?[\\/]/.test(String(entry)),
        );

      const first = startRuntime();
      const firstExited = new Promise((resolve) => first.once("exit", resolve));
      while (!writesDatabase() && first.exitCode === null) await Bun.sleep(1);
      expect(first.exitCode).toBeNull();
      // The desktop stops a runtime this way when its startup deadline passes.
      first.kill("SIGKILL");
      await firstExited;

      const retry = startRuntime();
      await waitForOwner(descriptorPath, retry);
      await runBinaryAsync(["close"], home, env);
    },
    TEST_TIMEOUT,
  );
});
