import type { ResourceRef } from "@pstdio/sdk/extensions";
import type { ActivityTypingEvent } from "pstdio-api-contracts";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";

export const participantId = crypto.randomUUID();
export type TypingNames = Map<string | null, string[]>;

export const observeTyping = (
  local: string,
  signal: AbortSignal,
  changed: (names: TypingNames) => void,
  leaseMs = 4000,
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
    if (signal.aborted || event.participantId === local) return;
    const key = JSON.stringify([event.participantId, event.thread]);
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

// Serialize starts and stops so a slow request can't revive an already sent draft.
export const typingSender = (binding: ResourceActivityBinding, resource: ResourceRef, thread: string | null) => {
  let last: number | undefined;
  let sending = false;
  let pending: boolean | undefined;
  const send = async (active: boolean) => {
    pending = active;
    if (sending) return;
    sending = true;
    while (pending !== undefined) {
      const next = pending;
      pending = undefined;
      try {
        await binding.typing?.(resource, { participantId, thread, active: next });
      } catch {
        // A missed pulse expires without blocking the draft.
      }
    }
    sending = false;
  };
  return {
    input() {
      const now = performance.now();
      if (last !== undefined && now - last < 1000) return;
      last = now;
      void send(true);
    },
    stop() {
      if (last === undefined) return;
      last = undefined;
      void send(false);
    },
  };
};
