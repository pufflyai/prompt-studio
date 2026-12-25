import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { PSTDIO_E2E_DEFAULT_EXTENSIONS } from "../default-extensions";
import { stopChildProcess } from "../scripts/child-process";
import { waitForProcessReady } from "../scripts/process-readiness";

export const getFreePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Failed to resolve free port"));
        return;
      }
      const { port } = address;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });

export const waitForReady = async (url: string, child: ChildProcess) =>
  waitForProcessReady(child, "API", async (signal) => {
    const response = await fetch(`${url}/healthz`, { signal });
    await response.body?.cancel();
    if (response.ok) return true;
  });

export type ApiInstance = {
  url: string;
  port: number;
  storagePath: string;
  homePath: string;
  logPath: string;
  process: ChildProcess;
  stop: () => Promise<void>;
};

interface StartApiOptions {
  /**
   * Tests must select the fixture harness or provide a controlled executable
   * for the provider they exercise.
   */
  env?: Record<string, string>;
  eventBusBufferSize?: number;
}

export const startApi = async (options: StartApiOptions = {}) => {
  const port = await getFreePort();
  const profile = mkdtempSync(join(tmpdir(), "pstdio-e2e-home-"));
  const homePath = join(profile, "sqlite-home");
  const storagePath = join(homePath, "storage");
  const evidenceRoot = join(import.meta.dirname, "../../test-results/source-runtime");
  mkdirSync(evidenceRoot, { recursive: true });
  const logPath = options.env?.PSTDIO_LOG_PATH ?? join(evidenceRoot, `${basename(profile)}.jsonl`);

  const child = spawn("bun", ["run", "../../packages/pst-api/src/server.ts"], {
    cwd: join(import.meta.dirname, "../.."),
    env: {
      ...process.env,
      PORT: String(port),
      PSTDIO_DB_PATH: join(homePath, "pstdio.db"),
      PSTDIO_ACCOUNT_FILE: join(homePath, "native-account.json"),
      PSTDIO_STORAGE_PATH: storagePath,
      PSTDIO_DEFAULT_EXTENSIONS: PSTDIO_E2E_DEFAULT_EXTENSIONS,
      PSTDIO_EXTENSION_WEBVIEW_BUILDS: "0",
      PSTDIO_EVENT_BUS_BUFFER_SIZE:
        options.eventBusBufferSize !== undefined ? String(options.eventBusBufferSize) : undefined,
      PSTDIO_HOME: homePath,
      PSTDIO_LOG_PATH: logPath,
      HOME: profile,
      BUN_INSTALL_CACHE_DIR: process.env.E2E_BUN_CACHE_DIR ?? process.env.BUN_INSTALL_CACHE_DIR,
      ...options.env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const stop = async () => {
    await stopChildProcess(child);
    rmSync(profile, { recursive: true, force: true });
  };
  const url = `http://127.0.0.1:${port}`;
  try {
    await waitForReady(url, child);
    child.stdout!.resume();
    child.stderr!.resume();
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    url,
    port,
    storagePath,
    homePath,
    logPath,
    process: child,
    stop,
  };
};
