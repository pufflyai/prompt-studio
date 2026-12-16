import { afterAll, afterEach, expect, test } from "bun:test";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { acquireFileMutationLock, registerFileMutationWorker } from "pstdio-paths";
import { apiLogger } from "./logger";
import { traceSetupPhase } from "./setup-phase";

const previous = { path: process.env.PSTDIO_LOG_PATH, level: process.env.PSTDIO_LOG_LEVEL };
const root = mkdtempSync(join(tmpdir(), "setup-phase-"));
const logPath = join(root, "logs.jsonl");
process.env.PSTDIO_LOG_PATH = logPath;
process.env.PSTDIO_LOG_LEVEL = "warn";

afterEach(() => {
  writeFileSync(logPath, "");
});

const entries = () =>
  readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

test("a pending setup operation is visible before it finishes at the default log level", async () => {
  const release = Promise.withResolvers<string>();
  const result = traceSetupPhase("project.extensions", { project_id: "project" }, () => release.promise);
  try {
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      event: "runtime.setup.phase",
      phase: "project.extensions",
      state: "started",
      project_id: "project",
    });
  } finally {
    release.resolve("installed");
  }
  expect(await result).toBe("installed");
  const [start, finish] = entries();
  expect(finish).toMatchObject({ span_id: start!.span_id, state: "completed", duration_ms: expect.any(Number) });
});

test("a failed setup operation records failure and preserves the original error", async () => {
  const failure = new Error("install failed");
  let caught: unknown;
  try {
    await traceSetupPhase("extension.dependencies", {}, async () => {
      throw failure;
    });
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(failure);
  const [start, finish] = entries();
  expect(finish).toMatchObject({ span_id: start!.span_id, state: "failed", duration_ms: expect.any(Number) });
});

test("host logs survive a worker being terminated during an append", async () => {
  const worker = new Worker(new URL("./log-writer.fixture.ts", import.meta.url));
  const release = registerFileMutationWorker(worker);
  try {
    const locked = once(worker, "message");
    worker.postMessage(logPath);
    await locked;
    const exiting = worker.terminate();
    apiLogger.error({ event: "relay.live.disconnected" }, "disconnected");
    await exiting;
    for (let i = 0; i < 100 && !readFileSync(logPath, "utf8"); i++) await Bun.sleep(5);
    expect(readFileSync(logPath, "utf8")).toContain("disconnected");
  } finally {
    await worker.terminate();
    release();
  }
});

afterAll(() => {
  if (previous.path === undefined) delete process.env.PSTDIO_LOG_PATH;
  else process.env.PSTDIO_LOG_PATH = previous.path;
  if (previous.level === undefined) delete process.env.PSTDIO_LOG_LEVEL;
  else process.env.PSTDIO_LOG_LEVEL = previous.level;
  rmSync(root, { recursive: true, force: true });
});

test("startup errors reach a contended log even before the app can close", async () => {
  const release = acquireFileMutationLock(logPath);
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "../server.ts")], {
    env: { ...process.env, PSTDIO_API_HOST: "0.0.0.0", PSTDIO_API_TOKEN: "", PSTDIO_LOG_TARGETS: "file" },
    stderr: "pipe",
  });
  try {
    const waiting = () => readdirSync(`${logPath}.lock`).some((file) => file.endsWith(".waiting"));
    for (let i = 0; i < 400 && !waiting() && child.exitCode === null; i++) await Bun.sleep(5);
    release();
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stderr).text()).toContain("Refusing to listen");
    expect(readFileSync(logPath, "utf8")).toContain("api.startup.error");
  } finally {
    release();
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
});
