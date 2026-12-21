import type { Records, RecordWindowQuery } from "pst-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";
import { kindName, requestHash } from "./identity";
import type { SpaceHandle } from "./service";

export const createRecordWatcher = (input: {
  ownerId: string;
  subscribe?: () => () => void;
  signal?: AbortSignal;
  ready: () => Promise<Pick<SpaceHandle, "replica" | "disposers">>;
  query: (query: RecordWindowQuery) => ReturnType<Records["query"]>;
}) => {
  const watch: Records["watch"] = (query, listener, options) => {
    let stopped = false;
    let release: (() => void) | undefined;
    let unsubscribe = () => {};
    let scheduled = false;
    let dirty = false;
    let last: string | undefined;
    let seq = 0;
    const close = () => {
      if (stopped) return;
      stopped = true;
      release?.();
      unsubscribe();
      input.signal?.removeEventListener("abort", close);
      options?.signal?.removeEventListener("abort", close);
    };
    const failed = (error: unknown) => {
      close();
      if (!input.signal?.aborted && !options?.signal?.aborted)
        apiLogger.warn({ err: error, event: "records.watch.failed" }, "Record window subscription stopped");
    };
    const refresh = () => {
      if (stopped) return;
      if (scheduled) {
        dirty = true;
        return;
      }
      scheduled = true;
      queueMicrotask(() => {
        if (stopped) return;
        // The read covers earlier invalidations. Writes while it is in flight
        // need one more read, even when this snapshot matches the last one.
        dirty = false;
        void input
          .query(query)
          .then((window) => {
            scheduled = false;
            if (stopped) return;
            if (dirty) refresh();
            const next = requestHash([
              window.rows.map(({ at: _at, ...row }) => row),
              window.total ?? null,
              window.next,
            ]);
            if (next === last) return;
            last = next;
            listener({ ...window, seq: ++seq });
          })
          .catch(failed);
      });
    };
    if (input.signal?.aborted || options?.signal?.aborted) return close;
    release = input.subscribe?.();
    input.signal?.addEventListener("abort", close, { once: true });
    options?.signal?.addEventListener("abort", close, { once: true });
    void input
      .ready()
      .then((space) => {
        if (stopped) return;
        const kind = kindName(input.ownerId, query.kind);
        const stop = space.replica.on((event) => {
          if (event.kinds.includes(kind)) refresh();
        });
        unsubscribe = () => {
          stop();
          space.disposers.delete(close);
        };
        space.disposers.add(close);
        refresh();
      })
      .catch(failed);
    return close;
  };
  return watch;
};
