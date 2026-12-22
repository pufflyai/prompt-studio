import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { workspaceExtensions, workspaceStarters } from "pst-extensions/distribution";
import { preparePackagedExtensionSource } from "../packaged/packaged-extension-source";
import { type RuntimeDescriptor, runtimeAuthorization } from "../packaged/packaged-serve-helpers";
import { stopWindowsDesktop } from "./critical/windows-desktop-stop";

const repo = join(import.meta.dirname, "../../../..");
const desktopFixtureExtensions = ["workspaces", "base-themes", "agent-quotas", "pstdio-terminal"];

export const prepareMemoryExtensions = async (root: string, signal: AbortSignal, includeFixtures = true) => {
  const defaults = workspaceStarters(repo);
  const entries = defaults.map(({ name, dir }) => ({ name, path: dir }));
  if (includeFixtures) {
    const extensions = workspaceExtensions(repo);
    for (const name of desktopFixtureExtensions) {
      if (defaults.some((entry) => entry.name === name)) continue;
      const matches = extensions.filter((entry) => entry.id === `pstdio.${name}`);
      if (matches.length !== 1) throw new Error(`Expected one desktop fixture extension for ${name}`);
      entries.push({ name, path: matches[0]!.dir });
    }
    entries.push({ name: "workbench-fixture", path: "packages/workbench-fixture" });
  }
  const sources: { installName: string; source: string }[] = [];
  for (const entry of entries) {
    const source = await preparePackagedExtensionSource(join(root, entry.name), join(repo, entry.path), {
      install: true,
      signal,
    });
    sources.push({ installName: entry.name, source });
  }
  return { defaults: defaults.map((entry) => entry.name), sources };
};

export const readMemoryRuntime = (home: string) => {
  const path = join(home, "runtime.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RuntimeDescriptor) : undefined;
};

export const memoryEnvironment = (home: string, defaults?: { installName: string; source: string }[]) => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    PSTDIO_HOME: home,
    PSTDIO_DB_PATH: join(home, "db.sqlite"),
    PSTDIO_STORAGE_PATH: join(home, "storage"),
    PSTDIO_ACCOUNT_FILE: join(home, "account.json"),
    USERPROFILE: home,
    APPDATA: join(home, "app-data"),
    LOCALAPPDATA: join(home, "local-app-data"),
    XDG_CONFIG_HOME: join(home, "config"),
    PSTDIO_LOG_PATH: join(home, "logs.jsonl"),
    ...(defaults ? { PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify({ defaultExtensions: defaults }) } : {}),
  };
  if (!defaults) delete env.PSTDIO_DEFAULT_EXTENSIONS;
  for (const key of [
    "ELECTRON_RUN_AS_NODE",
    "PSTDIO_API_URL",
    "PSTDIO_API_TOKEN",
    "PSTDIO_EXTENSION_SOURCE_ROOT",
    "PSTDIO_EXTENSION_RELEASE_REF",
    "PSTDIO_DESKTOP_EXTERNAL_RUNTIME",
  ])
    delete env[key];
  return env;
};

export const launchMemoryDesktop = async (
  executable: string,
  home: string,
  defaults: { installName: string; source: string }[] | undefined,
  signal: AbortSignal,
  launched: (pid: number) => void,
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
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((done) => child.once("close", () => done()));
      if (process.platform === "win32") await stopWindowsDesktop(child);
      else process.kill(-child.pid!, "SIGKILL");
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
  // Abort, failed startup and normal teardown share ownership of one close.
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= stop());
  const abort = () => {
    void close().catch((error) => console.error("Desktop cleanup failed during abort", error));
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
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
    browser = await chromium.connectOverCDP(await endpoint.promise);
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

export const memoryRequest = async (
  runtime: RuntimeDescriptor,
  path: string,
  body?: object,
  method: "GET" | "POST" | "PATCH" = body ? "POST" : "GET",
) => {
  const response = await fetch(`${runtime.origin}/v1${path}`, {
    method,
    headers: { ...runtimeAuthorization(runtime), "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Memory workload ${path} returned HTTP ${response.status}`);
  return response.json();
};
