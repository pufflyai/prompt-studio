import type { ScopedQuery } from "@pstdio/sdk/extensions";
import type { PaintCache } from "./paint-cache";

/** A cached display projection never accepts data into the live query's freshness ledger. */
export const cachedQuery = <T>(
  query: ScopedQuery<T>,
  cache: Pick<PaintCache, "ready" | "get" | "writer">,
  project: string,
  key: string,
) => {
  const remember = cache.writer(project, key);
  let cached = cache.get(project, key) as T | undefined;
  let accepted: T | undefined;
  let retired = false;
  let previous: ReturnType<typeof query.getSnapshot> | undefined;
  let previousCached: T | undefined;
  let display: ReturnType<typeof query.getSnapshot> | undefined;
  const listeners = new Set<() => void>();
  const snapshot = () => {
    const value = query.getSnapshot();
    if (query.isDisposed()) {
      cached = undefined;
      retired = true;
    }
    if (!retired && value.data !== undefined) {
      cached = undefined;
      if (!query.inspect().stale && !value.fetching && !value.error && accepted !== value.data) {
        accepted = value.data;
        remember(value.data);
      }
    }
    if (value.data !== undefined || cached === undefined || retired) return value;
    if (previous !== value || previousCached !== cached) {
      previous = value;
      previousCached = cached;
      display = { ...value, data: cached, loading: false, fetching: true };
    }
    return display!;
  };
  void cache.ready.then(() => {
    if (retired || query.isDisposed() || query.getSnapshot().data !== undefined) return;
    cached = cache.get(project, key) as T | undefined;
    for (const listener of listeners) listener();
  });
  return {
    ...query,
    getSnapshot: snapshot,
    subscribe(listener: () => void, options?: { automatic?: boolean }) {
      listeners.add(listener);
      const stop = query.subscribe(() => {
        snapshot();
        listener();
      }, options);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
    async read(signal?: AbortSignal) {
      const result = await query.read(signal);
      snapshot();
      return result;
    },
    async refresh(signal?: AbortSignal) {
      const result = await query.refresh(signal);
      snapshot();
      return result;
    },
  } satisfies ScopedQuery<T>;
};
