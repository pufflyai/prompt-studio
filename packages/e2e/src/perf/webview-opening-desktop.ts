import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { type RuntimeDescriptor, runtimeAuthorization } from "../packaged/packaged-serve-helpers";
import { memoryEnvironment, readMemoryRuntime } from "./desktop-memory-app";

export const launchOpeningDesktop = async (
  executable: string,
  home: string,
  defaults: { installName: string; source: string }[] | undefined,
  signal: AbortSignal,
  launched: (pid: number) => void,
  onBrowser?: (browser: Awaited<ReturnType<typeof chromium.connectOverCDP>>) => Promise<void>,
) => {
  mkdirSync(home, { recursive: true });
  const env = memoryEnvironment(home, defaults);
  const child = spawn(
    executable,
    ["--remote-debugging-port=0", `--user-data-dir=${join(home, "electron-user-data")}`],
    {
      cwd: home,
      env,
      stdio: "pipe",
      detached: true,
    },
  );
  if (!child.pid) throw new Error("Desktop did not start");
  launched(child.pid);
  const endpoint = Promise.withResolvers<string>();
  let stderr = "";
  child.stdout.resume();
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
    const address = /DevTools listening on (ws:\/\/\S+)/.exec(stderr)?.[1];
    if (address) endpoint.resolve(address);
  });
  child.once("error", endpoint.reject);
  child.once("exit", (code) => endpoint.reject(new Error(`Desktop exited with ${code}`)));
  void endpoint.promise.catch(() => {});
  let browser: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((done) => child.once("close", () => done()));
      if (process.platform === "win32") {
        const killed = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        if (killed.status !== 0 && child.exitCode === null)
          throw new Error("Could not stop the owned desktop process tree");
      } else process.kill(-child.pid!, "SIGKILL");
      await exited;
    }
    const runtime = readMemoryRuntime(home);
    if (runtime) {
      try {
        process.kill(runtime.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
    await browser?.close();
  };
  const abort = () => {
    void close();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (onBrowser) {
      browser = await chromium.connectOverCDP(await endpoint.promise);
      await onBrowser(browser);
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
    browser ??= await chromium.connectOverCDP(await endpoint.promise);
    await waitForOpeningWorkbench(browser, signal, () => child.exitCode !== null || child.signalCode !== null);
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
    await close();
    throw error;
  }
};

const waitForOpeningWorkbench = async (browser: Browser, signal: AbortSignal, exited: () => boolean) => {
  // HTTP readiness can precede cold first-party tool setup. Use the existing overall
  // deadline for native readiness; restart paint timestamps were captured before this wait.
  let workbenchReady = false;
  while (!workbenchReady) {
    signal.throwIfAborted();
    if (exited()) throw new Error("Owned desktop exited during setup");
    for (const page of browser.contexts().flatMap((context) => context.pages())) {
      const state = await page
        .evaluate(async () => {
          const bridge = (
            window as typeof window & {
              promptStudioDesktop?: { getStartupState(): Promise<{ kind: string; error?: { code: string } }> };
            }
          ).promptStudioDesktop;
          return bridge?.getStartupState();
        })
        .catch(() => undefined);
      if (state?.kind === "recovery") throw new Error(`Desktop setup failed: ${state.error?.code}`);
      if (state?.kind === "workbench") workbenchReady = true;
    }
    if (!workbenchReady) await Bun.sleep(100);
  }
};
