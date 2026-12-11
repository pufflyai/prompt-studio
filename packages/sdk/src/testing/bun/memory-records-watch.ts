import type { Records } from "pstdio-api-contracts/extension-kernel";
import type { Replica } from "pstdio-records";
import { memoryFingerprint } from "./memory-records-values";

export const createMemoryRecordWatch = (input: {
  replica: Replica;
  owner: string;
  query: Records["query"];
  isClosed(): boolean;
  stops: Set<() => void>;
}) => {
  const watch: Records["watch"] = (query, listener, options) => {
    const window = structuredClone(query);
    let stopped = false,
      scheduled = false,
      last: string | undefined,
      seq = 0;
    const close = () => {
      stopped = true;
      stop();
      input.stops.delete(close);
      options?.signal?.removeEventListener("abort", close);
    };
    const refresh = () => {
      if (stopped || scheduled || input.isClosed()) return;
      scheduled = true;
      void input
        .query(window)
        .then((result) => {
          scheduled = false;
          if (stopped || input.isClosed()) return;
          const fingerprint = memoryFingerprint([
            result.rows.map(({ at: _at, ...row }) => row),
            result.next,
            result.total ?? null,
          ]);
          if (fingerprint !== last) {
            last = fingerprint;
            listener({ ...result, seq: ++seq });
          }
        })
        .catch((error) => {
          close();
          if (!input.isClosed())
            queueMicrotask(() => {
              throw error;
            });
        });
    };
    const stop = input.replica.on((event) => {
      if (event.kinds.includes(`${input.owner}/${window.kind}`)) refresh();
    });
    if (input.isClosed() || options?.signal?.aborted) {
      close();
      return close;
    }
    input.stops.add(close);
    options?.signal?.addEventListener("abort", close, { once: true });
    refresh();
    return close;
  };
  return watch;
};
