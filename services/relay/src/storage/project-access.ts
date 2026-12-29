import { sql } from "drizzle-orm";
import { assertProjectActive, rejection } from "./accounts";
import type { connectRelay, RelayTransaction } from "./database";
import { findProjectHome, requireProjectHome } from "./project-homes";

export const projectAdvisoryKey = (key: string) => sql`hashtextextended(${`relay-project:${key}`}, 0)`;

export const tryLockProject = async (tx: RelayTransaction, projectKey: string) => {
  const lock = await tx.execute<{ acquired: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(${projectAdvisoryKey(projectKey)}) AS acquired`,
  );
  return lock.rows[0]!.acquired;
};

const releaseWithBody = (response: Response, release: () => void, signal: AbortSignal) => {
  const reader = response.body!.getReader();
  const cancelled = () => {
    void reader.cancel(signal.reason).catch(() => {});
    release();
  };
  signal.addEventListener("abort", cancelled, { once: true });
  const done = () => {
    signal.removeEventListener("abort", cancelled);
    release();
  };
  if (signal.aborted) cancelled();
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          signal.throwIfAborted();
          const result = await reader.read();
          signal.throwIfAborted();
          if (!result.done) return controller.enqueue(result.value);
          controller.close();
          done();
        } catch (error) {
          done();
          throw error;
        }
      },
      async cancel(reason) {
        try {
          await reader.cancel(reason);
        } finally {
          done();
        }
      },
    }),
    { status: response.status, headers: response.headers },
  );
};

// Use a separate connection pool so a stream holding admission never starves the storage owner
// that has to finish it. Shared admission holds until the request's work, including a download, drains.
export const createProjectAccess = (connection: ReturnType<typeof connectRelay>) => {
  const admit = async (tx: RelayTransaction, key: string, placeKey?: string) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${projectAdvisoryKey(key)})`);
    // The lock can wait for a move, and a request that named the old place must not follow the project out of it.
    if (placeKey && (await findProjectHome(tx, placeKey)) !== key) throw rejection(410, "project-retired");
    await assertProjectActive(tx, key);
  };
  return {
    /** The key that holds a place's data now. A write also passes the place, which is checked again under its lock. */
    locate: (placeKey: string, signal?: AbortSignal) =>
      connection.run((db) => requireProjectHome(db, placeKey), signal),
    write: <T>(
      { projectKey, placeKey }: { projectKey: string; placeKey?: string },
      handle: () => Promise<T>,
      signal?: AbortSignal,
    ) =>
      connection.run(
        (db) =>
          db.transaction(async (tx) => {
            await admit(tx, projectKey, placeKey);
            signal?.throwIfAborted();
            return handle();
          }),
        signal,
      ),
    /** Looks the place up on the connection it already holds. A second one could wait for this one forever. */
    async response(placeKey: string, signal: AbortSignal, handle: (key: string) => Promise<Response | undefined>) {
      const result = Promise.withResolvers<Response | undefined>();
      const released = Promise.withResolvers<void>();
      const serve = async (tx: RelayTransaction) => {
        const key = await requireProjectHome(tx, placeKey);
        await admit(tx, key, placeKey);
        signal.throwIfAborted();
        const response = await handle(key);
        if (signal.aborted) {
          await response?.body?.cancel(signal.reason);
          signal.throwIfAborted();
        }
        if (!response?.body || response.headers.get("content-type") !== "application/octet-stream") {
          result.resolve(response);
          return;
        }
        result.resolve(releaseWithBody(response, released.resolve, signal));
        await released.promise;
      };
      void connection.run((db) => db.transaction(serve), signal).catch(result.reject);
      return result.promise;
    },
  };
};
