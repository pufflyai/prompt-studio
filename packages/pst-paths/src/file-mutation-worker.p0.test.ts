import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { acquireFileMutationLock, withFileMutationLockAsync } from "./file-mutation-lock";
import {
  fileMutationWorkerMarker,
  pruneFileMutationWorkerMarkers,
  registerFileMutationWorker,
} from "./file-mutation-worker";

test("worker ownership markers are private to the user and retire with their worker", async () => {
  const worker = new Worker(new URL("./file-mutation-worker.fixture.ts", import.meta.url));
  const marker = fileMutationWorkerMarker(process.pid, worker.threadId);
  const release = registerFileMutationWorker(worker);
  try {
    const observed = await new Promise<string>((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      // The parent owns the marker and registers it before admitting work.
      worker.postMessage("read-marker");
    });
    expect(observed).toBe(marker);
    expect(existsSync(marker)).toBe(true);
    if (process.platform !== "win32") expect(statSync(dirname(marker)).mode & 0o077).toBe(0);
    await worker.terminate();
    expect(existsSync(marker)).toBe(false);
  } finally {
    await worker.terminate();
    release();
  }
});

test("a host waking after the lock deadline does not start a late mutation", async () => {
  const root = mkdtempSync(join(tmpdir(), "mutation-deadline-"));
  const path = join(root, "descriptor");
  const release = acquireFileMutationLock(path);
  const started = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(started);
  let mutated = false;
  try {
    const pending = withFileMutationLockAsync(path, () => {
      mutated = true;
    });
    clock.mockReturnValue(started + 5_001);
    release();
    const result = await pending.catch((error: Error) => error.message);
    expect(result).toBe("Timed out waiting for file mutation ownership");
    expect(mutated).toBe(false);
    expect(readdirSync(`${path}.lock`)).toEqual([]);
  } finally {
    clock.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a later lease request cannot pass a waiting reload", async () => {
  const root = mkdtempSync(join(tmpdir(), "mutation-order-"));
  const path = join(root, "descriptor");
  const release = acquireFileMutationLock(path);
  const order: string[] = [];
  const record = (name: string) =>
    withFileMutationLockAsync(path, () => {
      order.push(name);
    });
  try {
    const first = record("reload");
    release();
    const second = record("install");
    await Promise.all([first, second]);
    expect(order).toEqual(["reload", "install"]);
    expect(readdirSync(`${path}.lock`)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("markers of a killed host are removed while a live host keeps its own", async () => {
  const root = mkdtempSync(join(tmpdir(), "worker-markers-"));
  const killed = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"]);
  killed.kill("SIGKILL");
  await killed.exited;
  const live = `${process.pid}-1`;
  for (const name of [live, `${killed.pid}-1`, `${killed.pid}-2`, "notes.txt"])
    writeFileSync(join(root, name), "alive");
  try {
    await pruneFileMutationWorkerMarkers(root);
    expect(readdirSync(root).sort()).toEqual([live, "notes.txt"].sort());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
