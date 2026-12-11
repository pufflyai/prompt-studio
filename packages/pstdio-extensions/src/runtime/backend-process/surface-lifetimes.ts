import { createStorageMigration } from "pstdio-api-contracts";
import type { HandleMember, SurfaceStep } from "./surface";

// Register immediately, but close gates local delivery before the remote close can make its round trip.
export const subscription = (open: (args: unknown[]) => Promise<unknown>, [listener, ...args]: unknown[]) => {
  let closed = false;
  const signal = (args[0] as { signal?: AbortSignal } | undefined)?.signal;
  const deliver = (...event: unknown[]) => {
    if (!closed && !signal?.aborted && typeof listener === "function") return listener(...event);
  };
  const opened = open([deliver, ...args]);
  opened.catch(() => {});
  return {
    close() {
      if (closed) return;
      closed = true;
      void opened.then((handle) => (handle as { close?: () => unknown } | undefined)?.close?.()).catch(() => {});
    },
  };
};

/** Records watches return an unsubscribe function and accept the listener after their query. */
export const watchRecords = (open: (args: unknown[]) => Promise<unknown>, [query, listener, options]: unknown[]) => {
  let closed = false;
  const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
  const deliver = (event: unknown) => {
    if (!closed && !signal?.aborted && typeof listener === "function") return listener(event);
  };
  const opened = open([query, deliver, options]);
  opened.catch(() => {});
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", close);
    void opened.then((stop) => (typeof stop === "function" ? stop() : undefined)).catch(() => {});
  };
  if (signal?.aborted) close();
  else signal?.addEventListener("abort", close, { once: true });
  return close;
};

type StorageScope = { type: string; id?: string; resource?: { id?: string } };
type MigrationRun = (previous: number, migration: object) => unknown;

// Matches the namespaces used by createStorageApi for both root and scoped storage.
export const migrateNamespace = (extensionId: unknown, projectId: string, path: SurfaceStep[]) => {
  const scope = path.reduce<StorageScope | undefined>(
    (selected, step) => (step.name === "scope" ? (step.args?.[0] as StorageScope | undefined) : selected),
    undefined,
  );
  if (!scope || scope.type === "project") return [String(extensionId), projectId, "project", projectId];
  const id = scope.type === "resource" ? scope.resource?.id : scope.id;
  if (!id) throw new Error(`Storage scope ${scope.type} requires an id.`);
  return [String(extensionId), projectId, scope.type, id];
};

export const storageMigrate =
  (namespace: string[], call: (args: unknown[]) => Promise<unknown>) => (version: number, run: MigrationRun) =>
    call([
      version,
      (previous: number, migration: { moveCollection: unknown }) =>
        run(previous, { ...createStorageMigration([...namespace, version]), moveCollection: migration.moveCollection }),
    ]);

// Iteration starts the host call on the first `next()`, so creating the iterable stays synchronous.
export const lazyIterable = (open: () => Promise<unknown>): AsyncIterable<unknown> => ({
  [Symbol.asyncIterator]() {
    let inner: Promise<AsyncIterator<unknown>> | undefined;
    let finished = false;
    const iterator = () => {
      inner ??= open().then((iterable) => (iterable as AsyncIterable<unknown>)[Symbol.asyncIterator]());
      return inner;
    };
    return {
      async next() {
        if (finished) return { done: true, value: undefined };
        const result = await (await iterator()).next();
        if (finished) return { done: true, value: undefined };
        if (result.done) finished = true;
        return result;
      },
      async return(value?: unknown) {
        if (finished) return { done: true, value };
        finished = true;
        return (await (await inner)?.return?.(value)) ?? { done: true, value };
      },
    };
  },
});

// Calls reach the host's handle in call order, each without waiting for the one before, so a kill
// is never held behind a write the child does not read. A failed open rejects every member call.
export const openHandle = (opened: Promise<unknown>, members: Record<string, HandleMember>) => {
  opened.catch(() => {});
  const run = (name: string, args: unknown[]) =>
    opened.then((host) => (host as Record<string, (...args: unknown[]) => unknown>)[name]!(...args));
  const handle: Record<string, unknown> = {};
  for (const [name, member] of Object.entries(members)) {
    if (member === "id") handle[name] = crypto.randomUUID();
    else if (member === "promise") {
      const value = opened.then((host) => (host as Record<string, unknown>)[name]);
      value.catch(() => {});
      handle[name] = value;
    } else if (member === "notify")
      handle[name] = (...args: unknown[]) => {
        run(name, args).catch(() => {});
      };
    else if (member === "async") handle[name] = (...args: unknown[]) => run(name, args);
    else {
      let claimed = false;
      handle[name] = (...args: unknown[]) => {
        if (claimed) throw new Error(`${name}() has one consumer per handle.`);
        claimed = true;
        return lazyIterable(() => run(name, args));
      };
    }
  }
  return handle;
};
