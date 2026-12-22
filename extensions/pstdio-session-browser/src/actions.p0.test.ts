import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { act } from "./actions";
import { sessionStorage } from "./session-storage.test-fixture";

test("Open workspace follows the configured public opener", async () => {
  const opened: unknown[] = [];
  const target = {
    kind: "page" as const,
    page: { kind: "page" as const, extensionId: "example.reader", id: "inspect" },
    resource: { type: "workspace", id: "remote-workspace" },
  };
  const ctx = makeCommandContext({
    storage: sessionStorage(),
    params: {},
    overrides: {
      resources: { resolveOpenings: async () => [{ resource: { type: "workspace", id: "remote-workspace" }, target }] },
      navigation: { open: (target) => opened.push(target) },
    },
  });
  await act(ctx, {
    renderer: { rendererId: "sessions", resource: { type: "session", id: "remote-session" } },
    draftKey: "remote-session",
    action: { type: "openResource", id: "remote-workspace" },
  });
  expect(opened).toEqual([{ ...target, region: "side", open: "preview" }]);
});

const created = {
  type: "session" as const,
  id: "created",
  title: "Saved",
  status: "in_progress" as const,
  archived: false,
  agent: "agent",
  cwd: null,
  lastSelectedModel: "A",
  workspaceId: null,
  originalSessionId: null,
  createdAt: "",
  updatedAt: "",
  lastRequestStarted: null,
  lastRequestEnded: null,
  usage: null,
  last_selected_model: "A",
  workspace_id: null,
  original_session_id: null,
  created_at: "",
  updated_at: "",
  last_request_started: null,
  last_request_ended: null,
  anchors_json: [],
};

test("new-session handoff retires the source draft receipt while follow-ups await their own canonical echo", async () => {
  const opened: unknown[] = [];
  const ctx = makeCommandContext({
    storage: sessionStorage(),
    params: {},
    overrides: {
      sessions: { create: async () => created, followup: async () => {} },
      navigation: {
        open: (target) => {
          opened.push(target);
        },
      },
    },
  });
  const action = {
    type: "submit" as const,
    text: "First",
    attachments: [],
    values: { harness: { harnessId: "agent" } },
  };
  expect(await act(ctx, { renderer: { rendererId: "sessions" }, draftKey: "draft", action })).toEqual({
    snapshot: { messages: [], streaming: false },
  });
  expect(opened).toHaveLength(1);
  expect(
    await act(ctx, {
      renderer: { rendererId: "sessions", resource: { type: "session", id: "existing" } },
      draftKey: "existing",
      action,
    }),
  ).toEqual({});
});

for (const replaced of [false, true]) {
  test(
    replaced
      ? "a replacement cannot be returned as the acknowledged merge"
      : "queue changes return saved revisions without reading conversation history or harness controls",
    async () => {
      const item = { id: "queued-prompt-existing-1", position: 1, revision: "original", prompt: "First" };
      const target = { id: "queued-prompt-existing-2", position: 2, revision: "original-target", prompt: "Second" };
      const saved = {
        queuePosition: 2,
        revision: "combined",
        prompt: "First\n\nSecond",
        model: "A",
        params: {},
        attachments: [],
        steeringDelivery: null,
      };
      let savedRequests = [item, target].map(({ position, ...request }) => ({
        ...saved,
        ...request,
        queuePosition: position,
      }));
      const ctx = makeCommandContext({
        storage: sessionStorage(),
        params: {},
        overrides: {
          sessions: {
            combineQueuedFollowUps: async () => {
              savedRequests = [
                { ...saved, id: target.id, revision: replaced ? "concurrent-replacement" : saved.revision },
              ];
              return saved;
            },
            get: async () => ({
              ...created,
              id: "existing",
              projectId: "project",
              agentSessionId: null,
              sessionFileId: null,
              params: {},
            }),
            getExecutionState: async () => ({ kind: "local", available: true }),
            getQueuedMessages: async () => ({
              queue: {
                requests: savedRequests,
                activeRunStartedAt: null,
                steeringAvailable: false,
                steeringUnavailableReason: null,
              },
              messages: savedRequests.map((request) => ({
                id: request.id,
                role: "user",
                parts: [{ type: "text", text: request.prompt }],
              })),
            }),
            getConversation: async () => {
              throw new Error("Conversation history is unavailable");
            },
          },
        },
      });
      const result = await act(ctx, {
        renderer: { rendererId: "sessions", resource: { type: "session", id: "existing" } },
        draftKey: "existing",
        action: { type: "queue", operation: "combine", item, target, attachments: [], values: {} },
      });
      expect(result.snapshot?.messages).toBeUndefined();
      if (replaced) {
        expect(result.snapshot?.queuedFollowUps).toBeUndefined();
        return;
      }
      expect(result.snapshot?.queuedFollowUps).toMatchObject([
        {
          id: target.id,
          revision: saved.revision,
          prompt: saved.prompt,
          values: { harness: { harnessId: "agent", model: "A", params: {} } },
        },
      ]);
    },
  );
}
