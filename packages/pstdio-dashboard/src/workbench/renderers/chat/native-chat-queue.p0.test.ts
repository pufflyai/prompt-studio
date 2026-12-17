import { expect, test } from "bun:test";
import { chatRendererActionSchema } from "pstdio-api-contracts";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { runNativeChatAction } from "./native-chat-action";
import {
  projectQueuedFollowUps,
  queuedChatDraft,
  queuedChatGestures,
  resolveQueuedChatUpdate,
} from "./native-chat-queue";

test("resolving a moved edit preserves the projected request and uses its new address", () => {
  const saved = { id: "slot-1", position: 1, revision: "revision", prompt: "Second" };
  const projected = { ...saved, prompt: "First\n\nSecond" };
  expect(resolveQueuedChatUpdate([saved], projected)).toBe(projected);
  expect(resolveQueuedChatUpdate([{ ...saved, id: "slot-2", position: 2 }], projected)).toEqual({
    ...projected,
    id: "slot-2",
    position: 2,
  });
});

test("a live steering capability refresh clears a prior block but preserves per-request restrictions", () => {
  const session = createChatSession({
    initial: { queueSteeringUnavailableReason: "Harness cannot steer" },
    query: async () => ({}),
    action: async () => undefined,
  });
  expect(session.getSnapshot().conversation.queueSteeringUnavailableReason).toBe("Harness cannot steer");
  session.accept({
    revision: 1,
    snapshot: {
      queueSteeringUnavailableReason: null,
      queuedFollowUps: [{ id: "q", prompt: "Next", steeringUnavailableReason: "Delivery pending" }],
    },
  });
  expect(session.getSnapshot().conversation.queueSteeringUnavailableReason).toBeNull();
  expect(session.getSnapshot().queuedFollowUps[0]?.steeringUnavailableReason).toBe("Delivery pending");
});

test("queued control echoes update presentation without replacing query-derived base settings", async () => {
  const base = { provider: { harnessId: "test.agent", model: "A", params: { thinking: "A" } } };
  const queued = { provider: { harnessId: "test.agent", model: "B", params: { thinking: "low" } } };
  const session = createChatSession({ query: async () => ({ values: base }), action: async () => undefined });
  const release = session.retain();
  await session.query.read();
  expect(session.getSnapshot().draft.values).toEqual(base);
  const act = async () => ({ snapshot: { values: queued, notice: "Queue settings checked" } });
  await runNativeChatAction(session, { type: "control", id: "provider", values: queued }, act, true);
  expect(session.getSnapshot().draft.values).toEqual(base);
  expect(session.getSnapshot().conversation.notice).toBe("Queue settings checked");
  await runNativeChatAction(session, { type: "control", id: "provider", values: queued }, act, false);
  expect(session.getSnapshot().draft.values).toEqual(queued);
  release();
});

test("native queue editing and create-as-new preserve queued model and params instead of the active harness settings", () => {
  const active = {
    text: "Unsent",
    attachments: [],
    values: { provider: { harnessId: "test.agent", model: "A", params: { thinking: "A" } }, workspace: "ws" },
  };
  const item = {
    id: "queued",
    prompt: "Original",
    model: "B",
    values: { provider: { harnessId: "test.agent", model: "B", params: { thinking: "B" } } },
    params: { thinking: "B" },
    revision: "saved",
    attachments: [{ id: "file", name: "note.txt" }],
  };
  const edit = queuedChatDraft(active, item);
  for (const operation of ["update", "create"] as const) {
    const action = chatRendererActionSchema.parse({
      type: "queue",
      operation,
      item,
      prompt: "Prompt edit only",
      ...edit,
    });
    expect(action).toMatchObject({
      values: { provider: { harnessId: "test.agent", model: "B", params: { thinking: "B" } }, workspace: "ws" },
      attachments: item.attachments,
      item: { revision: "saved" },
    });
  }
  expect(active.values.provider.model).toBe("A");
});

test("a queue entry without a model never inherits a different active model or parameter", () => {
  expect(
    queuedChatDraft(
      {
        values: { provider: { harnessId: "test.agent", model: "A", params: { thinking: "A" } } },
      },
      {
        id: "q",
        prompt: "Queued",
        model: null,
        params: {},
        values: { provider: { harnessId: "test.agent", params: {} } },
      },
    ).values,
  ).toEqual({ provider: { harnessId: "test.agent", params: {} } });
});

test("unchanged queued references retain their edit identity across transcript updates", () => {
  const prompt = "Check [#RP-6](pst://extension-resource/session/created?extensionId=pstdio&projectId=project)";
  const queue = [{ id: "slot", prompt }];
  const first = projectQueuedFollowUps(queue, [], "project");
  expect(first[0]?.prompt).toBe("Check #RP-6");
  expect(projectQueuedFollowUps([...queue], [], "project")[0]).toBe(first[0]);
  expect(projectQueuedFollowUps(queue, [], "other")).toBe(queue);
  const plain = [{ id: "slot", prompt: "Next" }];
  expect(projectQueuedFollowUps(plain, [], "project")).toBe(plain);
});

test("queue actions preserve the captured linked prompt for later revision checks", async () => {
  const prompt = "Check [#RP-6](pst://extension-resource/session/created?extensionId=pstdio&projectId=project)";
  const queue = [
    { id: "slot", prompt, revision: "saved" },
    { id: "next", prompt, revision: "other" },
  ];
  const [a, b] = projectQueuedFollowUps(queue, [], "project");
  const calls: unknown[] = [];
  const gestures = queuedChatGestures(
    queue,
    async (op, item, extra) => {
      calls.push([op, item, extra?.target]);
    },
    () => {},
  );
  gestures.onQueuedFollowUpRemove!(a!.id, a);
  gestures.onQueuedFollowUpMove!(a!.id, "down", 1, { source: a!, target: b!, items: [a!, b!], placement: "after" });
  await Promise.resolve();
  await gestures.onQueuedFollowUpCombine!(a!, b!);
  await gestures.onQueuedFollowUpSteer!(b!);
  expect(calls).toEqual([
    ["remove", queue[0], undefined],
    ["move", queue[0], queue[1]],
    ["combine", queue[0], queue[1]],
    ["steer", queue[1], undefined],
  ]);
});
