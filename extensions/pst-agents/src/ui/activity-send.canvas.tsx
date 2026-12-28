import { useState } from "react";
import { wakeRunId } from "../storage";
import { AgentActivity } from "./activity-entry";
import type { ActivityTurn } from "./activity-view";
import type { Client } from "./shared";

export default { title: "Extensions/Supervisor/Send a message", fullscreen: true };

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

const turn = (id: string, markdown: string, extra: Partial<ActivityTurn> = {}): ActivityTurn => ({
  id,
  threadId: id,
  threadCreatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  actor: { name: "You" },
  markdown,
  answer: null,
  actions: [],
  status: "running",
  startsSession: true,
  canReply: true,
  canOpen: true,
  needsResolution: false,
  ...extra,
});

/**
 * Activity with a slow stand-in host. A message that contains "fail" fails until it is sent again with the same request key.
 * The first message that contains "refuse" is refused for good, so sending it again needs a new request key.
 */
function createSlowHost(): Client {
  const rows = [
    turn("release", "Is the release ready?", {
      status: "completed",
      answer: { text: "Yes. Every check passed.", truncated: false },
    }),
  ];
  const listeners = new Set<() => void>();
  const failed = new Set<string>();
  let refusedKey: string | undefined;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const commands = {
    "ui.activity.list": async () => ({
      agent: { id: "agent", name: "Supervisor", enabled: true },
      stateRevision: "1",
      items: rows.slice().reverse(),
      upcoming: [],
      nextCursor: null,
    }),
    "ui.activity.sessions": async () => ({ items: [], nextCursor: null }),
    "ui.activity.answers": async () => [],
    "ui.activity.submit": async (input: { agentId: string; key: string; prompt: string; threadId?: string }) => {
      await wait(1500);
      if (input.prompt.includes("fail") && !failed.has(input.key)) {
        failed.add(input.key);
        throw new Error("Supervisor is offline.");
      }
      if (input.prompt.includes("refuse")) {
        refusedKey ??= input.key;
        if (refusedKey === input.key) return { id: input.key, status: "refused", reason: "The model is not set up." };
      }
      const id = await wakeRunId(input.agentId, input.key);
      const root = rows.find((row) => row.id === input.threadId);
      rows.push(
        turn(id, input.prompt, root && { threadId: root.id, threadCreatedAt: root.createdAt, startsSession: false }),
      );
      // Activity can hear about the saved message before the sender gets its answer.
      for (const listener of listeners) listener();
      await wait(300);
      return { id, requestId: id };
    },
  };
  return {
    commands,
    events: {
      subscribe: (_event: unknown, listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    page: { params: () => ({}), updateParams: async () => undefined },
  } as unknown as Client;
}

export function SlowDelivery() {
  const [client] = useState(createSlowHost);
  return <AgentActivity client={client} agentId="agent" t={t} />;
}
