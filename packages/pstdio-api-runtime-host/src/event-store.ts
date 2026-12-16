import { EventEmitter } from "node:events";
import type { EventStore, EventSubscriptionOptions, JsonPatch } from "pstdio-api-contracts";

const DEFAULT_MAX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
// Limit catch-up work for a stalled transport. The history byte cap still applies independently.
const MAX_CATCH_UP_EVENTS = 32;
const PATCH_EVENT = "patch";
const CLOSE_EVENT = "close";

type EventStoreOptions = {
  maxSizeBytes?: number;
};

interface StoredPatch {
  patch: JsonPatch;
  size: number;
  byteEnd: bigint;
}

const byteLength = (entries: StoredPatch[]) => {
  const first = entries[0];
  const last = entries.at(-1);
  return first && last ? Number(last.byteEnd - first.byteEnd) + first.size : 0;
};

export const createEventStore = (options?: EventStoreOptions) => {
  const maxSize = options?.maxSizeBytes ?? DEFAULT_MAX_SIZE_BYTES;
  const history: StoredPatch[] = [];
  const emitter = new EventEmitter();
  // History retention and subscriber spans share one functional byte address.
  // Keep it monotonic even when an oversized patch empties retained history.
  let byteEnd = 0n;
  let closed = false;

  emitter.setMaxListeners(100);

  const evict = () => {
    while (byteLength(history) > maxSize && history.length > 0) {
      history.shift();
    }
  };

  const push = (patch: JsonPatch) => {
    if (closed) return;

    const size = Buffer.byteLength(JSON.stringify(patch));

    byteEnd += BigInt(size);
    const entry = { patch, size, byteEnd };
    history.push(entry);

    evict();

    emitter.emit(PATCH_EVENT, entry);
  };

  const getHistory = () => history.map((entry) => entry.patch);

  const subscribe = (options?: EventSubscriptionOptions): AsyncIterable<JsonPatch> => ({
    [Symbol.asyncIterator]: () => {
      const queue: StoredPatch[] = [];
      let queuedBytes = 0;
      // Distance from the tail, including interleaved controls. A cursor cannot pin evicted payloads.
      let pending = 0;
      let activityPending = false;
      let controlsBeforeSnapshot = 0;
      let resolve: ((value: IteratorResult<JsonPatch>) => void) | null = null;
      let done = closed;

      const deliver = (patch: JsonPatch) => {
        if (!resolve) return false;
        const ready = resolve;
        resolve = null;
        ready({ value: patch, done: false });
        return true;
      };
      const trackConversation = (entry: StoredPatch) => {
        if (!options?.conversationSnapshot) return false;
        const message = /^\/messages(?:\/|$)/.test(entry.patch.path);
        if (pending) pending++;
        else if (message) {
          controlsBeforeSnapshot = queue.length;
          pending = 1;
        }
        return message;
      };
      const onPatch = (entry: StoredPatch) => {
        if (options?.activityOnly) {
          activityPending = !deliver({ op: "replace", path: "/activity" });
          return;
        }
        if (deliver(entry.patch)) return;
        if (trackConversation(entry)) return;
        queue.push(entry);
        queuedBytes += entry.size;
      };

      onPatch.diagnostics = () => ({ events: queue.length, bytes: queuedBytes });

      const onClose = () => {
        done = true;
        emitter.off(PATCH_EVENT, onPatch);
        emitter.off(CLOSE_EVENT, onClose);

        if (resolve) {
          const r = resolve;
          resolve = null;
          r({ value: undefined as never, done: true });
        }
      };

      if (!done) {
        emitter.on(PATCH_EVENT, onPatch);
        emitter.on(CLOSE_EVENT, onClose);
      }

      const takeQueued = () => {
        const entry = queue.shift();
        if (!entry) return;
        queuedBytes -= entry.size;
        if (controlsBeforeSnapshot) controlsBeforeSnapshot--;
        return entry.patch;
      };

      const catchUp = () => {
        const entry = options?.preferPatches && pending <= MAX_CATCH_UP_EVENTS && history.at(-pending);
        if (!entry) {
          pending = 0;
          return options!.conversationSnapshot!();
        }
        pending--;
        // Controls are also retained independently so history eviction cannot lose an approval.
        if (entry === queue[0]) takeQueued();
        if (pending === queue.length) pending = 0;
        return entry.patch;
      };

      return {
        next: () => {
          if (activityPending) {
            activityPending = false;
            return Promise.resolve({ value: { op: "replace" as const, path: "/activity" }, done: false });
          }
          if (pending && controlsBeforeSnapshot === 0) {
            return Promise.resolve({ value: catchUp(), done: false });
          }
          const queued = takeQueued();
          if (queued) return Promise.resolve({ value: queued, done: false });

          if (done) {
            return Promise.resolve({ value: undefined as never, done: true });
          }

          return new Promise<IteratorResult<JsonPatch>>((r) => {
            resolve = r;
          });
        },

        return: () => {
          pending = 0;
          activityPending = false;
          queue.length = 0;
          queuedBytes = 0;
          onClose();
          return Promise.resolve({ value: undefined as never, done: true });
        },
      };
    },
  });

  const historyPlusStream = (): AsyncIterable<JsonPatch> => ({
    [Symbol.asyncIterator]: () => {
      const historySnapshot = history.length;
      let historyIndex = 0;
      const liveIterator = subscribe()[Symbol.asyncIterator]();

      return {
        next: () => {
          if (historyIndex < historySnapshot) {
            return Promise.resolve({ value: history[historyIndex++]?.patch, done: false });
          }

          return liveIterator.next();
        },

        return: () => liveIterator.return!(undefined as never),
      };
    },
  });

  const snapshotAndSubscribe = () => {
    const historySnapshot = getHistory();
    const liveIterator = subscribe()[Symbol.asyncIterator]();

    return {
      history: historySnapshot,
      stream: {
        [Symbol.asyncIterator]: () => liveIterator,
      },
    };
  };

  const close = () => {
    closed = true;
    emitter.emit(CLOSE_EVENT);
    emitter.removeAllListeners();
  };

  const diagnostics = () => {
    const subscribers = emitter.listeners(PATCH_EVENT) as Array<
      (() => void) & { diagnostics: () => { events: number; bytes: number } }
    >;
    let queuedEvents = 0;
    let queuedBytes = 0;
    for (const subscriber of subscribers) {
      const queue = subscriber.diagnostics();
      queuedEvents += queue.events;
      queuedBytes += queue.bytes;
    }
    return {
      historyEvents: history.length,
      historyBytes: byteLength(history),
      subscribers: subscribers.length,
      queuedEvents,
      queuedBytes,
    };
  };
  return {
    push,
    getHistory,
    subscribe,
    historyPlusStream,
    snapshotAndSubscribe,
    close,
    diagnostics,
  } satisfies EventStore & { close(): void; diagnostics(): unknown };
};
