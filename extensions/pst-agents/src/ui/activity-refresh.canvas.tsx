import { Box, Button } from "@chakra-ui/react";
import { useState } from "react";
import { AgentActivity } from "./activity-entry";
import type { Client } from "./shared";

export default { title: "Extensions/Supervisor/Refresh an expanded message", fullscreen: true };

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

/** A stand-in host. A new turn in a session makes Activity read the earlier replies again, which takes a moment. */
function createHost() {
  const listeners = new Set<() => void>();
  const createdAt = new Date(Date.now() - 24 * 60000).toISOString();
  const answer = { text: "The report starts here.", truncated: true };
  let changed = false;
  const commands = {
    "ui.activity.list": async () => ({
      agent: { id: "agent", name: "Supervisor", enabled: true },
      stateRevision: "1",
      items: ["report", "tools"].map((id) => ({
        id,
        threadId: id,
        threadCreatedAt: createdAt,
        createdAt,
        actor: { name: "You" },
        isScheduled: id === "tools",
        markdown: id === "report" ? "Send me the report." : "Check the tools.",
        status: "completed",
        answer: id === "report" && !changed ? answer : null,
        answerPending: id === "report" && changed,
        actions: [],
        startsSession: true,
        canReply: true,
        canOpen: true,
        needsResolution: false,
      })),
      upcoming: [],
      nextCursor: null,
    }),
    "ui.activity.sessions": async () => ({ items: [], nextCursor: null }),
    "ui.activity.answers": async (input: { ids: string[] }) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return input.ids.map(() => ({ answer, opening: undefined }));
    },
    "ui.activity.message": async (input: { id: string }) => ({
      text: input.id === "report" ? "The report starts here.\n\nThe report ends here." : null,
    }),
  };
  const client = {
    commands,
    events: {
      subscribe: (_event: unknown, listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    page: { params: () => ({}), updateParams: async () => undefined },
  } as unknown as Client;
  return {
    client,
    addTurn() {
      changed = true;
      for (const listener of listeners) listener();
    },
  };
}

export function NewTurnWhileExpanded() {
  const [host] = useState(createHost);
  return (
    <>
      <Box position="fixed" top="sm" right="md" zIndex="3">
        <Button size="xs" onClick={host.addTurn}>
          Add a turn
        </Button>
      </Box>
      <AgentActivity client={host.client} agentId="agent" t={t} />
    </>
  );
}
