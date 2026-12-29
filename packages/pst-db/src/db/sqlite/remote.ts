import { resolve } from "node:path";
import { restoreArtifactProjectionAdmission } from "../artifact-projection-admission";
import { deserializeDatabaseError } from "../database-worker/protocol";
import { attachConnection } from "./open";
import type { Request, Response } from "./requests";
import type { Command, Reply } from "./worker";

declare const PSTDIO_BUILD_DATABASE_WORKER: string | undefined;
const busy = new Set<Worker>();
export async function waitForDatabaseWorkersIdle(maxMs: number) {
  const end = performance.now() + maxMs;
  while (busy.size && performance.now() < end) await Bun.sleep(25);
}

export async function openSqliteWorker(options: {
  path: string;
  onLocked?: () => void;
  storageRoot?: string;
  onPhase?: (phase: import("../connection.pglite").DbOpenPhase) => void;
  onUnexpectedExit: (error: Error) => void;
  createWorker?: (url: string) => Worker;
}) {
  const path = options.path === ":memory:" ? options.path : resolve(options.path);
  const url =
    typeof PSTDIO_BUILD_DATABASE_WORKER === "string"
      ? PSTDIO_BUILD_DATABASE_WORKER
      : new URL("./worker.ts", import.meta.url).href;
  const worker = options.createWorker?.(url) ?? new Worker(url);
  // The session queue owns admission, including all savepoints in a transaction.
  // Exactly one reply can be outstanding, even while opening and draining.
  let pending: ReturnType<typeof Promise.withResolvers<unknown>> | undefined;
  let failure: Error | undefined;
  let publicationError: Error | undefined;
  let ready = false;
  let closed = false;
  function fail(error: Error) {
    if (closed || failure) return;
    failure = error;
    busy.delete(worker);
    pending?.reject(error);
    pending = undefined;
    worker.terminate();
    if (ready) options.onUnexpectedExit(error);
  }
  worker.onerror = (e) => fail(Error(e.message || "SQLite worker failed"));
  worker.addEventListener("close", () => fail(Error("SQLite worker exited")));
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data.type === "locked" || data.type === "phase") {
      try {
        if (data.type === "locked") options.onLocked?.();
        else options.onPhase?.(data.phase);
      } catch (error) {
        // Do not kill a worker halfway through creating a new file.
        publicationError = error instanceof Error ? error : Error(String(error));
      }
      return;
    }
    const current = pending;
    pending = undefined;
    busy.delete(worker);
    if (data.type === "failure") current?.reject(deserializeDatabaseError(data.error));
    else current?.resolve(data.result);
  };
  async function call(command: Command) {
    if (failure) throw failure;
    if (closed || pending) throw Error("SQLite worker unavailable");
    const next = Promise.withResolvers<unknown>();
    pending = next;
    busy.add(worker);
    try {
      worker.postMessage(command);
    } catch (error) {
      pending = undefined;
      busy.delete(worker);
      throw error;
    }
    return next.promise;
  }
  async function dispose() {
    try {
      if (!failure) await call({ type: "close" });
    } finally {
      closed = true;
      worker.terminate();
    }
  }
  try {
    await call({ type: "open", path, storageRoot: options.storageRoot });
    if (publicationError) throw publicationError;
    const connection = attachConnection(
      path,
      { send: <T extends Request>(request: T) => call(request) as Promise<Response<T>> },
      dispose,
    );
    await restoreArtifactProjectionAdmission(connection.db, path);
    if (failure) throw failure;
    ready = true;
    return connection;
  } catch (error) {
    await dispose().catch(() => {});
    throw error;
  }
}

export const createDb = ({ path }: { path: string }) =>
  openSqliteWorker({
    path,
    onUnexpectedExit(error) {
      setTimeout(() => {
        throw error;
      });
    },
  });
