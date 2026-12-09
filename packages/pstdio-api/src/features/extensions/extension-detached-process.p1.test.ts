import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fixtureLifetimeMs = 10_000;

const waitFor = async <T>(phase: string, read: () => T | undefined | Promise<T | undefined>, timeoutMs: number) => {
  const deadline = performance.now() + timeoutMs;
  while (true) {
    const value = await read();
    if (value !== undefined) return value;
    if (performance.now() >= deadline) throw new Error(`Timed out waiting for ${phase}`);
    await Bun.sleep(50);
  }
};

const readHeartbeat = (path: string) =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as { pid: number; tick: number }) : undefined;

test.each([0, 1500])("a detached extension command outlives its host after %ims startup", async (startupDelay) => {
  const home = mkdtempSync(join(tmpdir(), "extension-detached-"));
  const ready = join(home, "ready.json");
  const request = join(home, "request");
  const continued = join(home, "continued.json");
  const childScript = `
    const fs = require("node:fs");
    let tick = 0;
    const publish = (path) => {
      fs.writeFileSync(path + ".tmp", JSON.stringify({ pid: process.pid, tick: ++tick }));
      fs.renameSync(path + ".tmp", path);
    };
    setTimeout(() => process.exit(0), ${fixtureLifetimeMs});
    await Bun.sleep(${startupDelay});
    publish(${JSON.stringify(ready)});
    while (!fs.existsSync(${JSON.stringify(request)})) await Bun.sleep(50);
    publish(${JSON.stringify(continued)});
  `;
  const hostScript = `
    import { createProcessApi } from ${JSON.stringify(new URL("./extension-process-api.ts", import.meta.url).href)};
    const detached = await createProcessApi().spawnDetached({ command: [process.execPath, "--eval", ${JSON.stringify(childScript)}] });
    process.send(detached);
    process.disconnect();
  `;
  let childPid: number | undefined;
  let host: Bun.Subprocess | undefined;
  try {
    const fixtureHost = Bun.spawn([process.execPath, "--eval", hostScript], {
      // This host must allow descendants to outlive it. The test runner still owns cleanup.
      env: { ...process.env, BUN_FEATURE_FLAG_NO_ORPHANS: "0" },
      stdout: "ignore",
      stderr: "pipe",
      ipc(message) {
        childPid = (message as { pid: number }).pid;
      },
    });
    host = fixtureHost;
    const stderr = new Response(fixtureHost.stderr).text();
    const readExitCode = () => (fixtureHost.signalCode ? fixtureHost.exited : (fixtureHost.exitCode ?? undefined));
    const { started, pid } = await waitFor(
      "the detached child PID and startup heartbeat",
      async () => {
        const code = await readExitCode();
        if (code !== undefined && code !== 0)
          throw new Error(`Detached fixture host failed (${code}): ${await stderr}`);
        const started = readHeartbeat(ready);
        if (started !== undefined && childPid !== undefined) return { started, pid: childPid };
      },
      fixtureLifetimeMs,
    );
    expect(started.pid).toBe(pid);
    const exit = await waitFor("the detached fixture host to exit", readExitCode, 1_000);
    expect(exit, `Detached fixture host stderr: ${await stderr}`).toBe(0);

    // Request new work only after the host exits. Each heartbeat is published to a fresh path.
    writeFileSync(request, "");
    const afterExit = await waitFor(
      "the detached child's post-exit heartbeat",
      () => readHeartbeat(continued),
      fixtureLifetimeMs,
    );
    expect(afterExit.pid).toBe(pid);
    expect(afterExit.tick).toBeGreaterThan(started.tick);
  } finally {
    if (host?.exitCode === null && !host.signalCode) host.kill("SIGKILL");
    await host?.exited;
    if (childPid !== undefined) {
      try {
        process.kill(childPid, "SIGKILL");
      } catch {}
    }
    rmSync(home, { recursive: true, force: true });
  }
});
