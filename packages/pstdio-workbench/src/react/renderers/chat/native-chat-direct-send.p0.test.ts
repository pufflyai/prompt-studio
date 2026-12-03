import { expect, test } from "bun:test";
import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import type { QueuedSteeringResult } from "pstdio-api-contracts";
import { createChatSession } from "../../../extensions/contributions/chat-session";
import { nativeChatSendHandlers } from "./native-chat-direct-send";
import type { NativeChatHostServices } from "./native-chat-host";

const activeRun = {
  streaming: true,
  streamingStartedAt: 123,
  queueSteeringUnavailableReason: null,
} satisfies ChatRendererSnapshot;
const draft = { text: "A correction", values: {}, attachments: [{ id: "file", name: "Context.txt" }] };

const directSendFixture = (steer: NonNullable<NativeChatHostServices["steer"]>) => {
  const session = createChatSession({
    initial: activeRun,
    query: async () => ({}),
    action: async () => {
      throw new Error("This would queue the draft.");
    },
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

test("a direct send captures the active run and waits for its own transcript echo", async () => {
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
  const [optimistic] = session.getSnapshot().messages;
  expect(optimistic?.role).toBe("user");
  expect(session.getSnapshot().messages).toHaveLength(1);

  const otherQueueItem = { id: "other", prompt: draft.text, attachments: draft.attachments };
  session.accept({ revision: 1, snapshot: { queuedFollowUps: [otherQueueItem] } });
  expect(session.getSnapshot().messages[0]?.id).toBe(optimistic?.id);
  const delivered = { ...optimistic!, id: "native-delivery" };
  session.accept({ revision: 2, snapshot: { messages: [delivered] } });
  response.resolve({ status: "accepted", deliveryId: delivered.id });
  await pending;
  expect(session.getSnapshot().messages).toEqual([{ ...delivered, animationKey: optimistic?.id }]);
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
