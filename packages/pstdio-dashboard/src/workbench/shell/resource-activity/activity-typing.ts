import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { ActivityTypingEvent } from "pstdio-api-contracts";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";

const pulseIntervalMs = 1000;
const typingLeaseMs = 4000;
export const participantId = globalThis.crypto?.randomUUID?.();
export type TypingNames = Map<string | null, string[]>;

export const observeTyping = (
  local: string | undefined,
  signal: AbortSignal,
  changed: (names: TypingNames) => void,
  leaseMs = typingLeaseMs,
) => {
  const active = new Map<string, { event: ActivityTypingEvent; timer: ReturnType<typeof setTimeout> }>();
  const notify = () => {
    const names: TypingNames = new Map();
    for (const { event } of active.values()) {
      const group = names.get(event.thread) ?? [];
      group.push(event.name);
      names.set(event.thread, group);
    }
    changed(names);
  };
  signal.addEventListener(
    "abort",
    () => {
      for (const { timer } of active.values()) clearTimeout(timer);
      active.clear();
    },
    { once: true },
  );
  return (event: ActivityTypingEvent) => {
    if (signal.aborted || (event.deviceId === null && event.participantId === local)) return;
    const key = JSON.stringify([event.deviceId, event.participantId, event.thread]);
    const previous = active.get(key);
    clearTimeout(previous?.timer);
    const remove = () => {
      if (active.delete(key)) notify();
    };
    if (!event.active) return remove();
    active.set(key, { event, timer: setTimeout(remove, leaseMs) });
    if (previous?.event.name !== event.name) notify();
  };
};

// A reply popover can close and reopen before a previous request completes.
// Keep one in-flight request and only its latest successor across mounts.
type Pulse = () => Promise<void>;
const outgoing = new Map<string, { next?: Pulse }>();
const enqueue = async (key: string, pulse: Pulse) => {
  const running = outgoing.get(key);
  if (running) {
    running.next = pulse;
    return;
  }
  const queue: { next?: Pulse } = { next: pulse };
  outgoing.set(key, queue);
  while (queue.next) {
    const send = queue.next;
    queue.next = undefined;
    try {
      await send();
    } catch {
      // A missed pulse expires without blocking the draft.
    }
  }
  outgoing.delete(key);
};

export const typingSender = (
  binding: ResourceActivityBinding,
  resource: ResourceRef,
  thread: string | null,
  clock = () => performance.now(),
) => {
  let last: number | undefined;
  const send = (active: boolean) => {
    const publish = binding.typing;
    if (!publish || !participantId) return;
    // After one pulse interval, ongoing input can provide a fresh signal.
    // Replaying older input could revive an indicator after the writer left.
    const expires = clock() + pulseIntervalMs;
    void enqueue(JSON.stringify([resourceKey(resource), thread]), async () => {
      if (active && clock() >= expires) return;
      await publish(resource, { participantId, thread, active });
    });
  };
  return {
    input() {
      const now = clock();
      if (last !== undefined && now - last < pulseIntervalMs) return;
      last = now;
      send(true);
    },
    stop() {
      if (last === undefined) return;
      last = undefined;
      send(false);
    },
  };
};
