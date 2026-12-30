import type { LiveClientMessage, LiveControlMessage, LiveServerMessage } from "pst-sync-contracts";
import { resourceLivePrefix } from "pst-sync-contracts";

type Entry = { message: LiveControlMessage; remove: LiveControlMessage; count: number };
const different = (source: Map<string, Entry>, target: Map<string, Entry>) => {
  for (const entry of source) if (target.get(entry[0]) !== entry[1]) return entry;
};

/** Reconcile routing state one acknowledged operation at a time; never retain live payloads. */
const createQueue = (
  send: (message: LiveClientMessage) => boolean,
  refused: () => void,
  accepted: (message: LiveControlMessage) => void,
) => {
  const desired = new Map<string, Entry>();
  const applied = new Map<string, Entry>();
  let connected = false;
  let pending: { requestId: string; key: string; entry: Entry; adding: boolean } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let routingPending = false;
  const flush = () => {
    if (!connected) {
      routingPending = desired.size > 0;
      return;
    }
    if (pending || timer) {
      routingPending = true;
      return;
    }
    // Remove retired state first, including when replacing a full subscription set.
    const removed = different(applied, desired);
    const next = removed ?? different(desired, applied);
    routingPending = Boolean(next);
    if (!next) return;
    const [key, entry] = next;
    pending = { requestId: crypto.randomUUID(), key, entry, adding: !removed };
    if (!send({ ...(removed ? entry.remove : entry.message), requestId: pending.requestId })) pending = undefined;
  };
  const reset = () => {
    connected = false;
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
    applied.clear();
    routingPending = desired.size > 0;
  };
  return {
    // Sample the existing reconciliation; status reads do not scan routes or send work.
    pending: () => routingPending,
    reset,
    ready() {
      reset();
      connected = true;
      flush();
    },
    result(event: Extract<LiveServerMessage, { type: "control-result" }>) {
      if (!pending || pending.requestId !== event.requestId) return;
      const previous = pending;
      pending = undefined;
      if (event.retryAfterMs === null) {
        reset();
        refused();
      } else if (event.retryAfterMs > 0) {
        timer = setTimeout(() => {
          timer = undefined;
          flush();
        }, event.retryAfterMs);
      } else {
        if (previous.adding) {
          applied.set(previous.key, previous.entry);
          accepted(previous.entry.message);
        } else applied.delete(previous.key);
        flush();
      }
    },
    retain(key: string, message: LiveControlMessage, remove: LiveControlMessage) {
      const existing = desired.get(key);
      const entry = existing ?? { message, remove, count: 0 };
      entry.count++;
      desired.set(key, entry);
      if (applied.get(key) === entry)
        queueMicrotask(() => {
          if (desired.get(key) === entry && applied.get(key) === entry) accepted(entry.message);
        });
      flush();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (--entry.count === 0) desired.delete(key);
        flush();
      };
    },
  };
};

// A rate-limited resource subscription must not hold up document catch-up or its readiness.
export const createLiveControls = (...args: Parameters<typeof createQueue>) => {
  const normal = createQueue(...args);
  const resources = createQueue(...args);
  return {
    pending: normal.pending,
    reset() {
      normal.reset();
      resources.reset();
    },
    ready() {
      normal.ready();
      resources.ready();
    },
    result(event: Parameters<typeof normal.result>[0]) {
      normal.result(event);
      resources.result(event);
    },
    retain(key: string, message: LiveControlMessage, remove: LiveControlMessage) {
      const queue = "topic" in message && message.topic.startsWith(resourceLivePrefix) ? resources : normal;
      return queue.retain(key, message, remove);
    },
  };
};
