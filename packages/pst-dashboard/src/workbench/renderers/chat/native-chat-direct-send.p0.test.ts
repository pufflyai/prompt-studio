import { expect, test } from "bun:test";
import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import type { QueuedSteeringResult } from "pstdio-api-contracts";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { nativeChatComposerAvailability } from "./native-chat-composer";
import { nativeChatSendHandlers } from "./native-chat-direct-send";
import type { NativeChatHostServices } from "./native-chat-host";

const activeRun = {
  streaming: true,
  streamingStartedAt: 123,
  queueSteeringUnavailableReason: null,
} satisfies ChatRendererSnapshot;
const draft = { text: "A correction", values: {}, attachments: [{ id: "file", name: "Context.txt" }] };

const nativeEcho = (id: string) => ({
  id,
  role: "user" as const,
  parts: [
    { type: "text" as const, text: draft.text },
    { type: "file" as const, fileId: "file", url: "/file" },
  ],
});

const directSendFixture = (
  steer: NonNullable<NativeChatHostServices["steer"]>,
  action: Parameters<typeof createChatSession>[0]["action"] = async () => {
    throw new Error("This would queue the draft.");
  },
) => {
  const session = createChatSession({
    initial: activeRun,
    query: async () => ({}),
    action,
  });
  session.changeDraft(draft);
  const handlers = (conversation: ChatRendererSnapshot = activeRun) =>
    nativeChatSendHandlers({
      host: { steer },
      session,
      conversation,
      resource: { type: "session", id: "session-id" },
      draft,
      run: session.run,
    });
  return { session, handlers };
};

test("a direct send captures the active run, shows at once and adopts its own transcript echo", async () => {
  const response = Promise.withResolvers<QueuedSteeringResult>();
  const { session, handlers } = directSendFixture((input) => {
    expect(input).toEqual({
      sessionId: "session-id",
      runStartedAt: 123,
      text: draft.text,
      attachments: draft.attachments,
    });
    return response.promise;
  });
  const send = handlers().onSubmitNow!;
  const pending = send(draft.text, []);
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  expect(session.getSnapshot().messages).toMatchObject([
    {
      role: "user",
      parts: [
        { type: "text", text: draft.text },
        { type: "file", fileId: "file" },
      ],
    },
  ]);

  const otherQueueItem = { id: "other", prompt: draft.text, attachments: draft.attachments };
  session.accept({ revision: 1, snapshot: { queuedFollowUps: [otherQueueItem] } });
  const otherDelivery = {
    id: "other-delivery",
    role: "user" as const,
    parts: [
      { type: "text" as const, text: draft.text },
      { type: "file" as const, fileId: "file", url: "/file" },
    ],
  };
  session.accept({ revision: 2, snapshot: { messages: [otherDelivery] } });
  const deliveryId = "native-delivery";
  response.resolve({ status: "accepted", deliveryId });
  await pending;
  expect(session.getSnapshot().messages[0]).toEqual(otherDelivery);
  expect(session.getSnapshot().pending?.[0]?.deliveryId).toBe(deliveryId);
  session.accept({ revision: 3, snapshot: { messages: [otherDelivery, { ...otherDelivery, id: deliveryId }] } });
  expect(session.getSnapshot().messages.map(({ id }) => id)).toEqual([otherDelivery.id, deliveryId]);
  expect(session.getSnapshot().pending).toBeUndefined();
  expect(session.getSnapshot().draft).toEqual({ text: "", attachments: [], values: {} });
  expect(session.getSnapshot().queuedFollowUps).toEqual([otherQueueItem]);
  await session.dispose();
});

test("a rejected direct send returns the draft and is unavailable for an ended or unsupported response", async () => {
  const { session, handlers } = directSendFixture(async () => ({
    status: "rejected",
    reason: "stale_run",
    message: "The active response changed before the message was sent.",
  }));
  expect(handlers({ ...activeRun, streaming: false }).onSubmitNow).toBeUndefined();
  expect(
    handlers({ ...activeRun, queueSteeringUnavailableReason: "Cannot accept live input" }).onSubmitNow,
  ).toBeUndefined();
  await expect(handlers().onSubmitNow!(draft.text, [])).rejects.toThrow("The active response changed");
  expect(session.getSnapshot().draft).toEqual(draft);
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  await session.dispose();
});

test("a complete echo before an uncertain response keeps one message and clears the draft", async () => {
  const response = Promise.withResolvers<QueuedSteeringResult>();
  const { session, handlers } = directSendFixture(() => response.promise);
  const pending = handlers().onSubmitNow!(draft.text, []);
  const deliveryId = "retained-delivery";
  session.accept({
    revision: 1,
    snapshot: { messages: [nativeEcho(deliveryId)] },
  });
  const message = "Delivery has not been confirmed. The saved message is retained.";
  response.resolve({ status: "uncertain", deliveryId, message });
  await pending;
  expect(session.getSnapshot().messages.map(({ id }) => id)).toEqual([deliveryId]);
  expect(session.getSnapshot().draft).toEqual({ text: "", attachments: [], values: {} });
  expect(session.getSnapshot().error).toBeUndefined();
  expect(session.hasUnresolvedSubmission()).toBe(false);
  await session.dispose();
});

test("an unconfirmed direct send retains editable text without claiming delivery", async () => {
  const deliveryId = "held-delivery";
  let writes = 0;
  const { session, handlers } = directSendFixture(async () => {
    writes++;
    return { status: "uncertain", deliveryId, message: "Internal delivery state" };
  });
  const heldRow = {
    id: "held-row",
    prompt: draft.text,
    attachments: draft.attachments,
    steeringDelivery: { id: deliveryId, runStartedAt: "run" },
  };
  session.accept({ revision: 1, snapshot: { queuedFollowUps: [heldRow] } });
  await handlers().onSubmitNow!(draft.text, []);
  expect(session.getSnapshot().queuedFollowUps).toMatchObject([heldRow]);
  expect(session.getSnapshot().draft).toEqual(draft);
  expect(session.getSnapshot().messages).toEqual([]);
  expect(session.getSnapshot().error).toBeUndefined();
  expect(session.hasUnresolvedSubmission()).toBe(true);
  await expect(handlers().onSubmitNow!(draft.text, [])).rejects.toThrow();
  expect(writes).toBe(1);
  session.accept({
    revision: 2,
    snapshot: { messages: [{ id: deliveryId, role: "user", parts: [{ type: "text", text: draft.text }] }] },
  });
  expect(session.hasUnresolvedSubmission()).toBe(true);
  expect(session.getSnapshot().draft).toEqual(draft);
  expect(session.getSnapshot().queuedFollowUps).toMatchObject([heldRow]);
  session.accept({ revision: 3, snapshot: { messages: [nativeEcho(deliveryId)] } });
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  expect(session.hasUnresolvedSubmission()).toBe(false);
  expect(session.getSnapshot().draft).toEqual({ text: "", attachments: [], values: {} });
  expect(session.getSnapshot().messages).toHaveLength(1);
  await session.dispose();
});

test("an unconfirmed direct send does not block answering an agent question", async () => {
  const submitted: unknown[] = [];
  const { session, handlers } = directSendFixture(
    async () => ({ status: "uncertain", deliveryId: "held", message: "Internal state" }),
    async (action) => {
      submitted.push(action);
      return {};
    },
  );
  await handlers().onSubmitNow!(draft.text, []);
  const availability = nativeChatComposerAvailability({
    conversation: activeRun,
    sending: false,
    uploading: false,
    editingQueue: false,
    unresolved: session.hasUnresolvedSubmission(),
  });
  expect(availability).toMatchObject({
    composerRequestsDisabled: false,
    submitDisabled: true,
    agentQuestionSubmitDisabled: false,
  });
  const reply = {
    type: "submit",
    text: "",
    attachments: [],
    values: {},
    questionResponse: { callId: "question", answers: [["Yes"]] },
  } satisfies Parameters<typeof session.run>[0];
  await session.run(reply);
  expect(submitted).toEqual([reply]);
  expect(session.hasUnresolvedSubmission()).toBe(true);
  expect(session.getSnapshot().draft).toEqual(draft);
  await session.dispose();
});

test("a queue-only snapshot cannot bring back a held row after its transcript message arrives", async () => {
  const deliveryId = "settled-delivery";
  const { session } = directSendFixture(async () => ({ status: "uncertain", deliveryId, message: "Internal state" }));
  session.accept({
    revision: 1,
    snapshot: { messages: [{ id: deliveryId, role: "user", parts: [{ type: "text", text: draft.text }] }] },
  });
  session.accept({
    revision: 2,
    snapshot: {
      queuedFollowUps: [{ id: "held", prompt: draft.text, steeringDelivery: { id: deliveryId, runStartedAt: "run" } }],
    },
  });
  expect(session.getSnapshot().messages).toHaveLength(1);
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  await session.dispose();
});
