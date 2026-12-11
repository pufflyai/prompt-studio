import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { type RuntimeDescriptor, runtimeAuthorization } from "../packaged/packaged-serve-helpers";
import { memoryEnvironment, readMemoryRuntime } from "./desktop-memory-app";

export const launchOpeningDesktop = async (
  executable: string,
  home: string,
  defaults: { installName: string; source: string }[] | undefined,
  signal: AbortSignal,
  cleanupSignal: AbortSignal,
  launched: (pid: number) => void,
  onBrowser?: (browser: Awaited<ReturnType<typeof chromium.connectOverCDP>>) => Promise<void>,
  waitForWorkbench = true,
) => {
  mkdirSync(home, { recursive: true });
  const env = memoryEnvironment(home, defaults);
  const logPath = join(home, "logs.jsonl");
  const logStart = existsSync(logPath) ? statSync(logPath).size : 0;
  const child = spawn(
    executable,
    [
      // Match Electron's unsigned macOS test setup without changing background policy (ADR 0178).
      ...(process.platform === "darwin" ? ["--use-mock-keychain"] : []),
      "--remote-debugging-port=0",
      `--user-data-dir=${join(home, "electron-user-data")}`,
    ],
    {
      cwd: home,
      env,
      stdio: "pipe",
      detached: true,
    },
  );
  if (!child.pid) throw new Error("Desktop did not start");
  launched(child.pid);
  const childClosed = new Promise<void>((done) => child.once("close", () => done()));
  const endpoint = Promise.withResolvers<string>();
  let stderr = "";
  child.stdout.resume();
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + String(chunk)).slice(-1024 * 1024);
    const address = /DevTools listening on (ws:\/\/\S+)/.exec(stderr)?.[1];
    if (address) endpoint.resolve(address);
  });
  child.once("error", endpoint.reject);
  child.once("exit", (code) => endpoint.reject(new Error(`Desktop exited with ${code}`)));
  void endpoint.promise.catch(() => {});
  let browser: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
  let closing: Promise<void> | undefined;
  const stop = async () => {
    // The spawned process group is our only termination authority. A descriptor
    // on disk can belong to an earlier launch whose PID has since been reused.
    await stopOpeningProcess(child, childClosed, cleanupSignal);
    if (browser) await withinOpeningDeadline(browser.close(), cleanupSignal);
  };
  const close = () => (closing ??= stop());
  const abort = () => {
    void close().catch((error) => console.error(`Owned desktop cleanup failed: ${String(error)}`));
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (onBrowser) {
      browser = await withinOpeningDeadline(
        chromium.connectOverCDP(await withinOpeningDeadline(endpoint.promise, signal)),
        signal,
      );
      await withinOpeningDeadline(onBrowser(browser), signal);
    }
    let runtime: RuntimeDescriptor | undefined;
    while (!runtime) {
      signal.throwIfAborted();
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(`Owned desktop exited before runtime readiness: ${stderr}`);
      const descriptor = readMemoryRuntime(home);
      if (descriptor) {
        const ready = await fetch(`${descriptor.origin}/runtime/ready`, {
          headers: runtimeAuthorization(descriptor),
          signal,
        }).catch(() => undefined);
        // A relaunch can observe the previous process descriptor until the new
        // runtime publishes its authenticated ready endpoint.
        if (ready?.ok) runtime = descriptor;
      }
      if (!runtime) await Bun.sleep(100);
    }
    browser ??= await withinOpeningDeadline(
      chromium.connectOverCDP(await withinOpeningDeadline(endpoint.promise, signal)),
      signal,
    );
    if (waitForWorkbench)
      await waitForOpeningWorkbench(
        browser,
        logPath,
        logStart,
        signal,
        () => child.exitCode !== null || child.signalCode !== null,
      );
    return {
      browser,
      runtime,
      desktopExited: () => child.exitCode !== null || child.signalCode !== null,
      close: async () => {
        signal.removeEventListener("abort", abort);
        await close();
      },
    };
  } catch (error) {
    signal.removeEventListener("abort", abort);
    console.error(
      JSON.stringify({
        event: "opening.setup.failed",
        error: String(error),
        stderr: stderr.slice(-2000).replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]"),
      }),
    );
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Desktop setup and cleanup failed");
    }
    throw error;
  }
};

const waitForOpeningWorkbench = async (
  browser: Browser,
  logPath: string,
  logStart: number,
  signal: AbortSignal,
  exited: () => boolean,
) => {
  // Native lifecycle events remain authoritative when Chromium suspends a hidden
  // lifecycle renderer. Read only this launch's appended records, never prior readiness.
  const readStates = createOpeningStateReader(logPath, logStart);
  console.log(
    JSON.stringify({
      event: "opening.native.targets",
      targets: browser
        .contexts()
        .flatMap((context) => context.pages())
        .map((page) => {
          const url = URL.parse(page.url());
          return `${url?.protocol}//${url?.host}${url?.pathname}`.replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]");
        }),
    }),
  );
  while (true) {
    signal.throwIfAborted();
    if (exited()) throw new Error("Owned desktop exited during setup");
    const states = readStates();
    for (const state of states) console.log(JSON.stringify({ event: "opening.native.state", state }));
    const failed = states.find((state) => ["recovery", "closing", "detached"].includes(state));
    if (failed) throw new Error(`Desktop entered ${failed} during startup`);
    if (states.at(-1) === "workbench") return;
    await Bun.sleep(100);
  }
};

const createOpeningStateReader = (logPath: string, logStart: number) => {
  let cursor = logStart;
  let partial = "";
  return () => {
    if (!existsSync(logPath)) return [];
    const fd = openSync(logPath, "r");
    let bytes: number;
    const buffer = Buffer.alloc(64 * 1024);
    try {
      const end = statSync(logPath).size;
      if (end < cursor) throw new Error("Owned desktop startup log was truncated");
      const chunks: Buffer[] = [];
      while (cursor < end) {
        bytes = readSync(fd, buffer, 0, Math.min(buffer.length, end - cursor), cursor);
        if (bytes === 0) throw new Error("Owned desktop startup log changed during read");
        chunks.push(Buffer.from(buffer.subarray(0, bytes)));
        cursor += bytes;
      }
      partial += Buffer.concat(chunks).toString("utf8");
    } finally {
      closeSync(fd);
    }
    const lines = partial.split("\n");
    partial = lines.pop()!;
    return lines.flatMap<string>((line) => {
      try {
        const entry = JSON.parse(line);
        if (entry.event === "desktop.workbench.startup")
          console.log(JSON.stringify({ event: "opening.native.phase", phase: entry.phase, state: entry.state }));
        return entry.event === "desktop.state.changed" && typeof entry.state === "string" ? [entry.state] : [];
      } catch {
        return [];
      }
    });
  };
};

const processGroupAlive = (pid: number) => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

export const withinOpeningDeadline = async <T>(operation: Promise<T>, signal: AbortSignal) => {
  const aborted = Promise.withResolvers<never>();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  try {
    return await Promise.race([operation, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
};

const stopOpeningProcess = async (child: ChildProcess, closed: Promise<void>, signal: AbortSignal) => {
  const pid = child.pid;
  if (!pid) throw new Error("Owned desktop has no process identity");
  try {
    if (child.exitCode === null && child.signalCode === null) {
      await terminateOpeningProcess(child, pid, signal);
    } else if (process.platform === "win32" || processGroupAlive(pid)) {
      // A dead leader no longer authorizes killing a potentially reused identity.
      // Nor does its exit prove that its descendants stopped.
      throw new Error("Desktop leader exited before owned tree cleanup could be established");
    }
    await withinOpeningDeadline(closed, signal);
    while (process.platform !== "win32" && processGroupAlive(pid)) {
      signal.throwIfAborted();
      await Bun.sleep(10);
    }
  } catch (error) {
    throw new Error(
      `Owned desktop cleanup incomplete: ${JSON.stringify({
        pid,
        exitCode: child.exitCode,
        signalCode: child.signalCode,
        groupAlive: process.platform === "win32" ? "unknown" : processGroupAlive(pid),
      })}`,
      { cause: error },
    );
  }
};

const terminateOpeningProcess = async (child: ChildProcess, pid: number, signal: AbortSignal) => {
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    const killed = new Promise<number | null>((resolve, reject) => {
      killer.once("error", reject);
      killer.once("close", resolve);
    });
    try {
      if ((await withinOpeningDeadline(killed, signal)) !== 0)
        throw new Error("Could not stop the owned desktop process tree");
    } finally {
      if (killer.exitCode === null) killer.kill("SIGKILL");
    }
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
    if (process.platform !== "darwin" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    // Same exiting-group fallback as the repository's packaged desktop runner.
    child.kill("SIGKILL");
  }
};
