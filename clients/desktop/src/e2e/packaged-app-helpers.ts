import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { redactSensitiveText } from "pst-logging";
import type { RuntimeDescriptor } from "pstdio/runtime";
import { resolvePackagedLayout } from "../packaging/package-layout";
import { registerPackagedCleanup, spawnPackagedProcess, stopPackagedProcess } from "../testing/packaged-fixture";
import { attachPackagedLogs, startupFailure } from "../testing/packaged-test-evidence";
import { removeTestDirectory } from "../testing/remove-test-directory";
import { stopPackagedRuntime } from "../testing/stop-packaged-runtime";
import { waitForLifecyclePage, waitForWorkbenchPage } from "./desktop-pages";
import { startElectronTrace } from "./electron-trace";
import { waitForVisibleElement } from "./visible-element-timing";

const desktopRoot = resolve(import.meta.dirname, "../..");

const packageLayout = resolvePackagedLayout(desktopRoot, process.platform, process.arch);

const packagedEnvironment = (home: string) => {
  const env = Object.fromEntries(
    Object.entries({
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PST_/i.test(key))),
      APPDATA: join(home, "app-data"),
      HOME: home,
      LOCALAPPDATA: join(home, "local-app-data"),
      PSTDIO_HOME: home,
      PSTDIO_DB_PATH: join(home, "pstdio.db"),
      PSTDIO_STORAGE_PATH: join(home, "storage"),
      PSTDIO_LOG_PATH: join(home, "logs.jsonl"),
      USERPROFILE: home,
      XDG_CONFIG_HOME: join(home, "config"),
    }).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
};

export const createPackagedHome = () => {
  const home = mkdtempSync(join(tmpdir(), "pstdio-desktop-package-"));
  registerPackagedCleanup(() => removePackagedHome(home));
  return home;
};

export const readDescriptor = (home: string) => {
  const path = join(home, "runtime.json");
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as RuntimeDescriptor;
};

export const waitForDescriptor = async (
  home: string,
  predicate: (descriptor: RuntimeDescriptor) => boolean | Promise<boolean> = () => true,
) => {
  let descriptor: RuntimeDescriptor | null = null;
  // The test owns the startup deadline. A shorter cap here would end a slow first launch
  // before its startup benchmark or functional check can finish. A steady interval keeps
  // polling from delaying startup measurements.
  await expect
    .poll(
      () => {
        descriptor = readDescriptor(home);
        return descriptor !== null && predicate(descriptor);
      },
      {
        message: "Packaged desktop runtime did not publish the expected descriptor",
        intervals: [100],
        timeout: test.info().timeout,
      },
    )
    .toBe(true);
  return descriptor as unknown as RuntimeDescriptor;
};

const waitForDevTools = (child: ChildProcess) =>
  new Promise<string>((resolveConnection, rejectConnection) => {
    // The test deadline bounds this wait. Fixture cleanup stops a hung app, which settles it through exit.
    let stderr = "";
    let connected = false;
    registerPackagedCleanup(async () => {
      if (!connected) await test.info().attach("electron-stderr", { body: stderr, contentType: "text/plain" });
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
      const connection = stderr.match(/DevTools listening on (ws:\/\/\S+)/)?.[1];
      if (!connection) return;
      connected = true;
      resolveConnection(connection);
    });
    child.once("exit", (code) => rejectConnection(new Error(`Packaged app exited with code ${code}\n${stderr}`)));
    child.once("error", rejectConnection);
  });

export type PackagedWindow = {
  home: string;
  browser: Browser;
  child: ChildProcess;
  lifecyclePage: Page;
  startedAt: number;
  runtime?: RuntimeDescriptor;
  finishTrace: () => Promise<void>;
};

export type PackagedApp = PackagedWindow & { runtime: RuntimeDescriptor; page: Page; readyInMs: number };

const launchPackaged = async <T>(
  home: string,
  runtimeEnvironment: Record<string, string>,
  waitForStartup: (home: string) => Promise<T>,
  resourceLink?: string,
) => {
  const startedAt = Date.now();
  const child = spawnPackagedProcess(
    packageLayout.executable,
    [
      "--remote-debugging-port=0",
      `--user-data-dir=${join(home, "electron-user-data")}`,
      ...(resourceLink ? [resourceLink] : []),
    ],
    {
      cwd: home,
      env: { ...packagedEnvironment(home), ...runtimeEnvironment },
      stdio: "pipe",
    },
  );
  child.stdout.resume();
  let browser: Browser | null = null;
  let finishTrace: (() => Promise<void>) | undefined;
  let phase = "waiting for the Electron debugging endpoint";
  try {
    const endpoint = await waitForDevTools(child);
    phase = "waiting for runtime startup before connecting to Electron";
    // Keep the debugging connection out of the spawned runtime. See ADR 0020.
    const startup = await waitForStartup(home);
    phase = "connecting to Electron";
    browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];
    if (!context) throw new Error("Packaged app did not create a browser context");
    finishTrace = await startElectronTrace(context, `packaged-${child.pid}`);
    phase = "waiting for the lifecycle page";
    const lifecyclePage = await waitForLifecyclePage(context);
    return { home, browser, child, lifecyclePage, startedAt, startup, finishTrace };
  } catch (error) {
    try {
      if (finishTrace) await finishTrace();
      else
        await test.info().attach(`packaged-${child.pid}-unavailable`, {
          body: redactSensitiveText(`Electron trace did not start: ${phase}. ${String(error)}`, [
            readDescriptor(home)?.token ?? "",
          ]),
          contentType: "text/plain",
        });
    } finally {
      await stopPackagedProcess(child);
      await browser?.close().catch(() => {});
    }
    throw startupFailure(error, home, [readDescriptor(home)?.token ?? ""]);
  }
};

export const launchPackagedWindow = async (
  home: string,
  runtimeEnvironment: Record<string, string> = {},
  resourceLink?: string,
) => {
  const { startup: runtime, ...window } = await launchPackaged(
    home,
    runtimeEnvironment,
    waitForDescriptor,
    resourceLink,
  );
  return { ...window, runtime };
};

export const launchPackagedRecovery = async (home: string, runtimeEnvironment: Record<string, string> = {}) => {
  const { startup: _startup, ...window } = await launchPackaged(home, runtimeEnvironment, async () => {
    const logPath = join(home, "logs.jsonl");
    // A failed sidecar has exited before CDP attaches, preserving ADR 0020's process isolation.
    await expect
      .poll(
        () => existsSync(logPath) && readFileSync(logPath, "utf8").includes('"event":"desktop.runtime.start.failed"'),
        { timeout: test.info().timeout },
      )
      .toBe(true);
  });
  return window;
};

export const launchPackagedApp = async (
  home: string,
  runtimeEnvironment: Record<string, string> = {},
  resourceLink?: string,
) => {
  const app = await launchPackagedWindow(home, runtimeEnvironment, resourceLink);
  try {
    const page = await waitForWorkbenchPage(app.lifecyclePage, app.runtime.origin);
    const visibleAt = await waitForVisibleElement(page, "#root");
    // Direct exec bypasses LaunchServices activation. See ADR 0150.
    if (process.platform === "darwin") {
      const activation = spawnPackagedProcess(
        "osascript",
        [
          "-l",
          "JavaScript",
          "-e",
          `ObjC.import("AppKit"); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${app.child.pid}); if (app.isNil()) throw new Error("Owned desktop process is not an NSRunningApplication"); const before = app.active; const accepted = app.activateWithOptions(2); console.log(JSON.stringify({ before, accepted, after: app.active })); if (!accepted) throw new Error("Native application activation request was refused");`,
        ],
        { stdio: "pipe" },
      );
      activation.stdout.on("data", (chunk) => console.log("Native desktop activation", String(chunk).trim()));
      activation.stderr.on("data", (chunk) => console.error(String(chunk).trim()));
      await new Promise<void>((resolve, reject) => {
        activation.once("error", reject);
        activation.once("exit", (code) =>
          code === 0 ? resolve() : reject(new Error(`Native app activation exited with ${code}`)),
        );
      });
    }
    return { ...app, page, readyInMs: visibleAt - app.startedAt };
  } catch (error) {
    await disposePackagedApp(app);
    throw startupFailure(error, home, [app.runtime.token]);
  }
};

export const waitForExit = (child: ChildProcess) =>
  test.step("Wait for packaged app process to exit", async () => {
    await new Promise<void>((resolveExit, rejectExit) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolveExit();
        return;
      }
      const timeout = setTimeout(() => rejectExit(new Error("Packaged app did not exit gracefully")), 10_000);
      child.once("exit", () => {
        clearTimeout(timeout);
        resolveExit();
      });
    });
    expect(child.exitCode).toBe(0);
    expect(child.signalCode).toBeNull();
  });

export const forwardPackagedLink = async (home: string, uri: string) => {
  if (process.platform === "darwin") {
    // Check the packaged declaration and deliver the URL via LaunchServices to
    // this running bundle without changing the developer's default handler.
    const bundle = resolve(packageLayout.executable, "../../..");
    const types = execFileSync(
      "/usr/bin/plutil",
      ["-extract", "CFBundleURLTypes", "json", "-o", "-", join(bundle, "Contents/Info.plist")],
      { encoding: "utf8" },
    );
    expect(JSON.parse(types)).toContainEqual(expect.objectContaining({ CFBundleURLSchemes: ["pst", "pstdio"] }));
    const open = spawnPackagedProcess("/usr/bin/open", ["-a", bundle, uri], { stdio: "pipe" });
    await waitForExit(open);
    return;
  }
  const child = spawnPackagedProcess(
    packageLayout.executable,
    [`--user-data-dir=${join(home, "electron-user-data")}`, uri],
    {
      cwd: home,
      env: packagedEnvironment(home),
      stdio: "pipe",
    },
  );
  child.stdout.resume();
  child.stderr.resume();
  await waitForExit(child);
};

export const runPackagedCli = (home: string, args: string[], runtimeEnvironment: Record<string, string> = {}) =>
  test.step(`Run packaged CLI ${args[0] ?? ""}`, () =>
    new Promise<{ exitCode: number | null; stderr: string; stdout: string }>((resolveExit) => {
      const child = spawnPackagedProcess(packageLayout.sidecar, args, {
        cwd: home,
        env: { ...packagedEnvironment(home), ...runtimeEnvironment },
        stdio: "pipe",
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.once("exit", (exitCode) => resolveExit({ exitCode, stderr, stdout }));
    }));

export const disposePackagedApp = async (app: PackagedWindow | null) => {
  if (!app) return;
  try {
    await app.finishTrace();
  } finally {
    // The test owns Electron. CDP Browser.close can wait on its live monitoring resources.
    await stopPackagedProcess(app.child);
    await app.browser.close().catch(() => {});
  }
};

export const removePackagedHome = async (home: string) => {
  if (!existsSync(home)) return;
  const runtime = readDescriptor(home);
  try {
    if (runtime) await test.step("Stop remaining packaged runtime", () => stopPackagedRuntime(runtime.pid));
  } finally {
    try {
      await test.step("Attach packaged runtime logs", () =>
        attachPackagedLogs(home, [runtime?.token ?? ""], test.info()));
    } finally {
      await test.step("Remove packaged app directory", () => removeTestDirectory(home));
    }
  }
};
