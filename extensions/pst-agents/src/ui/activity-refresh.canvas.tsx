import { Box, Button } from "@chakra-ui/react";
import { useState } from "react";
import { AgentActivity } from "./activity-entry";
import type { Client } from "./shared";

export default { title: "Extensions/Supervisor/Refresh an expanded message", fullscreen: true };

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

const row = (id: string, minute: number, extra: Record<string, unknown> = {}) => ({
  id,
  threadId: "report",
  threadCreatedAt: new Date(Date.UTC(2026, 0, 5, 9)).toISOString(),
  createdAt: new Date(Date.UTC(2026, 0, 5, 9, minute)).toISOString(),
  actor: { name: "You" },
  markdown: `Question ${minute}`,
  status: "completed",
  answer: { text: "Yes.", truncated: false },
  answerPending: false,
  actions: [],
  startsSession: true,
  canReply: true,
  canOpen: true,
  needsResolution: false,
  ...extra,
});

/** A stand-in host. A new turn in a session makes Activity read the earlier replies again, which takes a moment. */
function createHost() {
  const listeners = new Set<() => void>();
  const answer = { text: "The report starts here.", truncated: true };
  const plan = "I will check the tools.";
  let changed = false;
  let finished = false;
  let followUps = 0;
  const commands = {
    "ui.activity.list": async () => ({
      agent: { id: "agent", name: "Supervisor", enabled: true },
      stateRevision: "1",
      items: [
        row("report", 0),
        row("long", 1, {
          markdown: "Send me the report.",
          answer: changed ? null : answer,
          answerPending: changed,
        }),
        ...Array.from({ length: followUps }, (_, index) => row(`follow-up-${index}`, index + 2)),
        row("tools", 0, { threadId: "tools", markdown: "Check the tools.", isScheduled: true, answer: null }),
        row("wake", 0, {
          threadId: "wake",
          markdown: "Check the build.",
          isScheduled: true,
          answer: finished ? { text: "The build passed.", truncated: true } : null,
        }),
        row("live", 0, {
          threadId: "live",
          markdown: "Check the release.",
          status: finished ? "completed" : "running",
          opening: { text: plan, truncated: true },
          answer: finished ? { text: "The release is ready.", truncated: false } : null,
        }),
        row("notes", 0, {
          threadId: "notes",
          sessionId: "notes",
          isAutomated: true,
          opening: { text: "I will write the release notes.", truncated: true },
        }),
      ],
      upcoming: [],
      nextCursor: null,
    }),
    "ui.activity.sessions": async () => ({ items: [], nextCursor: null }),
    "ui.activity.resources": async ({ sessionIds }: { sessionIds: string[] }) =>
      sessionIds.map((sessionId) => ({
        sessionId,
        resources: [{ id: "ticket", type: "ticket", label: "PS-148 Release notes", target: { kind: "page" } }],
      })),
    "ui.activity.answers": async (input: { ids: string[] }) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return input.ids.map(() => ({ answer, opening: undefined }));
    },
    "ui.activity.message": async (input: { id: string }) => {
      const messages: Record<string, string> = {
        long: "The report starts here.\n\nThe report ends here.",
        notes: "I will write the release notes.\n\nThen I will share them.",
        wake: "The build passed.\n\nNo step was slow.",
        live: finished ? `${plan}\n\nThen the notes.\n\nThen the version.` : `${plan}\n\nThen the notes.`,
      };
      return { text: messages[input.id] ?? null };
    },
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
    addFollowUps() {
      followUps += 2;
      for (const listener of listeners) listener();
    },
    finishRuns() {
      finished = true;
      for (const listener of listeners) listener();
    },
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
        <Button size="xs" onClick={host.addFollowUps}>
          Add two replies
        </Button>
        <Button size="xs" onClick={host.finishRuns}>
          Finish the runs
        </Button>
      </Box>
      <AgentActivity client={host.client} agentId="agent" t={t} />
    </>
  );
}
