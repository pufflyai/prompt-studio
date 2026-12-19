import { createHash } from "node:crypto";
import type { ActivityTyping, ActivityTypingEvent, ActivityTypingFrame } from "pstdio-api-contracts";

const scopeOf = (resource: string) => createHash("sha256").update(resource).digest("hex");
type Listener = (event: ActivityTypingEvent) => void;

export const createActivityTyping = (
  identity: () => Promise<{ label: string }>,
  publish: (projectId: string, frame: ActivityTypingFrame) => Promise<void>,
) => {
  const listeners = new Map<string, Set<Listener>>();
  const receive = (projectId: string, frame: ActivityTypingFrame, deviceId: string | null) => {
    for (const listener of listeners.get(JSON.stringify([projectId, frame.scope])) ?? [])
      listener({ ...frame.event, deviceId });
  };
  return {
    receive,
    watch(projectId: string, resource: string, listener: Listener) {
      const key = JSON.stringify([projectId, scopeOf(resource)]);
      const group = listeners.get(key) ?? new Set<Listener>();
      listeners.set(key, group);
      group.add(listener);
      return () => {
        group.delete(listener);
        if (!group.size) listeners.delete(key);
      };
    },
    async send(projectId: string, resource: string, signal: ActivityTyping) {
      const { label } = await identity();
      const frame: ActivityTypingFrame = {
        kind: "activity-typing",
        scope: scopeOf(resource),
        event: { ...signal, name: label },
      };
      receive(projectId, frame, null);
      await publish(projectId, frame);
    },
    close: () => listeners.clear(),
  };
};
