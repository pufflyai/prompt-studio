import type { Records, RecordWindowQuery } from "pstdio-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";
import { kindName, requestHash } from "./identity";
import type { SpaceHandle } from "./service";

export const createRecordWatcher = (input: {
  ownerId: string;
  signal?: AbortSignal;
  ready: () => Promise<SpaceHandle>;
  query: (query: RecordWindowQuery) => ReturnType<Records["query"]>;
}) => {
  const watch: Records["watch"] = (query, listener, options) => {
    let stopped = false;
    let unsubscribe = () => {};
    let scheduled = false;
    let last: string | undefined;
    let seq = 0;
    const close = () => {
      stopped = true;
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
      if (stopped || scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        void input
          .query(query)
          .then((window) => {
            scheduled = false;
            if (stopped) return;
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
