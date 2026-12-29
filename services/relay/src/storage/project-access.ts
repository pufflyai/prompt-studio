import { sql } from "drizzle-orm";
import { assertProjectActive, rejection } from "./accounts";
import type { connectRelay, RelayTransaction } from "./database";
import { findProjectHome, requireProjectHome } from "./project-homes";

export const projectAdvisoryKey = (key: string) => sql`hashtextextended(${`relay-project:${key}`}, 0)`;

/** How long a request waits for a project that is moving or being deleted before the caller has to try again. */
const admissionWaitMs = 2_000;
const admissionRetryMs = 100;
class ProjectBusy extends Error {}

const isLockTimeout = (error: unknown): boolean =>
  error instanceof Error && ((error as { code?: unknown }).code === "55P03" || isLockTimeout(error.cause));

/**
 * Waits until no request uses the project, then keeps new ones out until the transaction ends. New requests are
 * also kept out while this waits, so even a busy project comes to rest. Use with `whenClaimed`.
 */
export const claimProject = async (tx: RelayTransaction, projectKey: string, waitMs: number) => {
  await tx.execute(sql`SELECT set_config('lock_timeout', ${`${waitMs}ms`}, true)`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectAdvisoryKey(projectKey)})`);
  await tx.execute(sql`SELECT set_config('lock_timeout', '0', true)`);
};

/** Runs work that claims a project. Gives `undefined` when the project stays in use for longer than the claim waits. */
export const whenClaimed = <T>(work: Promise<T>) =>
  work.catch((error) => {
    if (isLockTimeout(error)) return undefined;
    throw error;
  });

export const tryLockProject = async (tx: RelayTransaction, projectKey: string) => {
  const lock = await tx.execute<{ acquired: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(${projectAdvisoryKey(projectKey)}) AS acquired`,
  );
  return lock.rows[0]!.acquired;
};

const lockingMs = 500;

/**
 * Background work that locks the same project again and again calls this between its steps. Waiting requests only
 * check now and then whether the project is free, so the pause is long enough for each of them to notice.
 */
export const createProjectPace = () => {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < lockingMs) return;
    await Bun.sleep(admissionRetryMs * 1.5);
    since = performance.now();
  };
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
    // Fails at once while a move or a deletion holds the project or waits for it.
    const lock = await tx.execute<{ acquired: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock_shared(${projectAdvisoryKey(key)}) AS acquired`,
    );
    if (!lock.rows[0]!.acquired) throw new ProjectBusy();
    // The project can move between the lookup and the lock. A request for the old place must not follow it.
    if (placeKey && (await findProjectHome(tx, placeKey)) !== key) throw rejection(410, "project-retired");
    await assertProjectActive(tx, key);
  };
  // Requests share few connections, so one that has to wait gives its connection back in the meantime.
  const admitted = async <T>(work: (tx: RelayTransaction) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const deadline = performance.now() + admissionWaitMs;
    while (true) {
      // A lease that ends with an error closes its connection, and a busy project is no reason for that.
      const result = await connection.run(
        (db) =>
          db.transaction(work).then(
            (value) => ({ value }),
            (error) => {
              if (error instanceof ProjectBusy) return undefined;
              throw error;
            },
          ),
        signal,
      );
      if (result) return result.value;
      signal?.throwIfAborted();
      if (performance.now() > deadline) throw rejection(503, "unavailable");
      await Bun.sleep(admissionRetryMs);
    }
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
      admitted(async (tx) => {
        await admit(tx, projectKey, placeKey);
        signal?.throwIfAborted();
        return handle();
      }, signal),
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
      void admitted(serve, signal).catch(result.reject);
      return result.promise;
    },
  };
};
