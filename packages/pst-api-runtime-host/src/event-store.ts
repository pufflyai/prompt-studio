import { EventEmitter } from "node:events";
import type { EventStore, EventSubscriptionOptions, JsonPatch } from "pst-api-contracts";

const DEFAULT_MAX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
// Limit the number of deltas ahead of an approval even when history is large.
const MAX_REPLAY_PATCHES = 128;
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
      let conversationChanged = false;
      // Distance from the end of shared history. Never hold an evicted payload.
      let replayDistance = 0;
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
      const markConversationChanged = () => {
        if (conversationChanged) return;
        controlsBeforeSnapshot = queue.length;
        replayDistance = options?.replayConversation ? 1 : 0;
        conversationChanged = true;
      };
      const onPatch = (entry: StoredPatch) => {
        if (options?.activityOnly) {
          activityPending = !deliver({ op: "replace", path: "/activity" });
          return;
        }
        if (deliver(entry.patch)) return;
        if (replayDistance > 0) replayDistance++;
        if (options?.conversationSnapshot && /^\/messages(?:\/|$)/.test(entry.patch.path)) {
          // Keep the owner reference in options, never a snapshot per producer update.
          markConversationChanged();
          return;
        }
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
        if (conversationChanged) controlsBeforeSnapshot--;
        return entry.patch;
      };

      const replay = () => {
        if (!replayDistance || replayDistance > MAX_REPLAY_PATCHES) return;
        const entry = history[history.length - replayDistance];
        if (!entry) return;
        // A control was also saved independently in case the history rolled over.
        if (queue[0] === entry) {
          queue.shift();
          queuedBytes -= entry.size;
        }
        if (--replayDistance === 0) conversationChanged = false;
        return entry.patch;
      };
      const nextConversationPatch = () => {
        const patch = replay();
        if (patch) return patch;
        replayDistance = 0;
        conversationChanged = false;
        return options!.conversationSnapshot!();
      };
      return {
        next: () => {
          if (activityPending) {
            activityPending = false;
            return Promise.resolve({ value: { op: "replace" as const, path: "/activity" }, done: false });
          }
          if (conversationChanged && controlsBeforeSnapshot === 0) {
            return Promise.resolve({ value: nextConversationPatch(), done: false });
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
          conversationChanged = false;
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
