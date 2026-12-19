import { expect, test } from "bun:test";
import { UnresolvedSubmissionError } from "@pstdio/ui";
import { visibleChatDraftAttachments } from "./chat-pending-submission";
import { createChatSession } from "./chat-session";

const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const file = { id: "file-A", name: "A.txt" };
const action = { type: "submit" as const, text: "Queued work", attachments: [file], values: { model: "B" } };

test("an early direct echo cannot clear a separate ordinary follow-up with the same text", async () => {
  const response = Promise.withResolvers<{ status: "accepted"; deliveryId: string }>();
  const chat = createChatSession({ initial: { streaming: true }, query: async () => ({}), action: async () => ({}) });
  const input = { ...action, attachments: [] };
  await chat.run(input);
  expect(chat.getSnapshot().queuedFollowUps).toHaveLength(1);
  const sending = chat.run(input, undefined, () => response.promise);
  chat.accept({
    revision: 1,
    snapshot: { messages: [{ id: "direct", role: "user", parts: [{ type: "text", text: input.text }] }] },
  });
  expect(chat.getSnapshot().queuedFollowUps).toHaveLength(1);
  response.resolve({ status: "accepted", deliveryId: "direct" });
  await sending;
  expect(chat.getSnapshot().messages).toHaveLength(1);
  expect(chat.getSnapshot().queuedFollowUps).toHaveLength(1);
  await chat.dispose();
});

test("a direct send's held row identifies it while the agent has not read it yet", async () => {
  const response = Promise.withResolvers<{ status: "accepted"; deliveryId: string }>();
  const chat = createChatSession({ initial: { streaming: true }, query: async () => ({}), action: async () => ({}) });
  const input = { ...action, attachments: [] };
  const sending = chat.run(input, undefined, () => response.promise);
  const sent = chat.getSnapshot().messages;
  expect(sent).toMatchObject([{ role: "user", parts: [{ type: "text", text: input.text }] }]);
  chat.accept({
    revision: 1,
    snapshot: {
      queuedFollowUps: [{ id: "held", prompt: input.text, steeringDelivery: { id: "direct", runStartedAt: "run" } }],
    },
  });
  expect(chat.getSnapshot().queuedFollowUps).toHaveLength(0);
  expect(chat.getSnapshot().messages).toEqual(sent);
  expect(chat.getSnapshot().pending?.[0]?.deliveryId).toBe("direct");
  // The server owns the message now, so the composer is free while the agent finishes its tool.
  await sending;
  expect(chat.getSnapshot().sending).toBe(false);
  const echo = { id: "direct", role: "user" as const, parts: [{ type: "text" as const, text: input.text }] };
  chat.accept({ revision: 2, snapshot: { messages: [echo] } });
  expect(chat.getSnapshot().messages).toEqual([{ ...echo, animationKey: sent[0]!.id }]);
  response.resolve({ status: "accepted", deliveryId: "direct" });
  await settle();
  expect(chat.getSnapshot().messages).toEqual([{ ...echo, animationKey: sent[0]!.id }]);
  expect(chat.getSnapshot().queuedFollowUps).toHaveLength(0);
  expect(chat.getSnapshot().pending ?? []).toEqual([]);
  await chat.dispose();
});

test("a released direct send never unlocks a newer send, and a late rejection returns its text", async () => {
  const first = Promise.withResolvers<{ status: "accepted"; deliveryId: string }>();
  const second = Promise.withResolvers<{ status: "accepted"; deliveryId: string }>();
  const chat = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => ({}),
  });
  const input = { ...action, attachments: [] };
  const sending = chat.run(input, undefined, () => first.promise);
  const held = { id: "held", prompt: input.text, steeringDelivery: { id: "direct", runStartedAt: "run" } };
  chat.accept({ revision: 1, snapshot: { queuedFollowUps: [held] } });
  await sending;
  const next = { ...input, text: "Also check the tests" };
  const sendingNext = chat.run(next, undefined, () => second.promise);
  expect(sendingNext).not.toBe(sending);
  expect(chat.getSnapshot().sending).toBe(true);
  first.reject(new Error("Agent stopped"));
  await settle();
  // The newer send still owns the composer, and the failed text comes back to it.
  expect(chat.getSnapshot().sending).toBe(true);
  expect(chat.getSnapshot().draft.text).toContain(input.text);
  expect(chat.getSnapshot().error).toBe("Agent stopped");
  expect(chat.getSnapshot().pending?.map((item) => item.text)).toEqual([next.text]);
  second.resolve({ status: "accepted", deliveryId: "next" });
  await sendingNext;
  expect(chat.getSnapshot().sending).toBe(false);
  await chat.dispose();
});

test("a direct send whose response is lost keeps its held delivery visible", async () => {
  const response = Promise.withResolvers<{ status: "accepted"; deliveryId: string }>();
  const recovery = { copyDraft: async () => {}, dismiss: () => {}, discard: () => {}, isRetained: () => true };
  const chat = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => ({}),
    trackSubmission: async (_action, execute) => {
      await execute().catch(() => {});
      throw new UnresolvedSubmissionError(recovery);
    },
  });
  const input = { ...action, attachments: [] };
  const sending = chat.run(input, undefined, () => response.promise);
  const held = { id: "held", prompt: input.text, steeringDelivery: { id: "direct", runStartedAt: "run" } };
  chat.accept({ revision: 1, snapshot: { queuedFollowUps: [held] } });
  expect(chat.getSnapshot().pending?.[0]?.deliveryId).toBe("direct");
  await sending;
  response.reject(new Error("Response lost"));
  await settle();
  expect(chat.getSnapshot().pending?.[0]).toMatchObject({ deliveryId: "direct", unresolved: expect.anything() });
  // The send renders no message after an unresolved failure, so its held row stays visible.
  expect(chat.getSnapshot().queuedFollowUps).toMatchObject([{ id: "held", steeringDelivery: { id: "direct" } }]);
  expect(chat.getSnapshot().messages.filter((message) => message.role === "user")).toEqual([]);
  chat.accept({ revision: 2, snapshot: { streaming: false, queuedFollowUps: [held] } });
  expect(chat.getSnapshot().queuedFollowUps).toMatchObject([{ id: "held" }]);
  await chat.dispose();
});

test("input handed to the live run shows in the transcript until its run ends", () => {
  const held = {
    id: "held",
    prompt: "Look at the logs too",
    activeRunStartedAt: "run",
    steeringDelivery: { id: "delivery", runStartedAt: "run" },
  };
  const waiting = { id: "waiting", prompt: "Then write the summary" };
  const chat = createChatSession({
    initial: { streaming: true, queuedFollowUps: [held, waiting] },
    query: async () => ({}),
    action: async () => ({}),
  });
  chat.accept({ revision: 1, snapshot: { queuedFollowUps: [held, waiting] } });
  expect(chat.getSnapshot().queuedFollowUps).toEqual([waiting]);
  expect(chat.getSnapshot().messages).toEqual([
    { id: "delivery", role: "user", delivery: "pending", parts: [{ type: "text", text: held.prompt }] },
  ]);
  // A different run never read this input, so it stays a visible unconfirmed request.
  chat.accept({ revision: 2, snapshot: { queuedFollowUps: [{ ...held, activeRunStartedAt: "next" }, waiting] } });
  expect(chat.getSnapshot().queuedFollowUps.map(({ id }) => id)).toEqual(["held", "waiting"]);
  expect(chat.getSnapshot().messages).toEqual([]);
  chat.accept({ revision: 3, snapshot: { streaming: false, queuedFollowUps: [held, waiting] } });
  expect(chat.getSnapshot().queuedFollowUps.map(({ id }) => id)).toEqual(["held", "waiting"]);
  expect(chat.getSnapshot().messages).toEqual([]);
});

test("a send queued while the chat was idle leaves the transcript when its queue row arrives", async () => {
  const held = deferred();
  const session = createChatSession({
    initial: { streaming: false },
    query: async () => ({}),
    action: async (command) => {
      if (command.type === "queue") return { snapshot: { queuedFollowUps: [] } };
      return {};
    },
  });
  const queued = { id: "saved", prompt: action.text, attachments: [file] };
  const sent = session.run(action, () => held.promise);
  expect(session.getSnapshot().messages[0]?.role).toBe("user");
  session.accept({ revision: 1, snapshot: { streaming: true, queuedFollowUps: [queued] } });
  expect(session.getSnapshot().messages).toEqual([]);
  expect(session.getSnapshot().queuedFollowUps).toEqual([queued]);
  held.resolve({});
  await sent;
  await session.run({ type: "queue", operation: "remove", item: queued, values: {}, attachments: [] });
  await session.run({ type: "stop" });
  session.accept({ revision: 2, snapshot: { streaming: false, queuedFollowUps: [] } });
  await session.run({ ...action, text: "New message", attachments: [] });
  const next = { id: "next", role: "user" as const, parts: [{ type: "text" as const, text: "New message" }] };
  session.accept({ revision: 3, snapshot: { messages: [next] } });
  expect(session.getSnapshot().messages).toMatchObject([next]);
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("held streaming sends retain one pending queue row across owner presentations without changing canonical messages", async () => {
  const held = deferred();
  const history = [{ id: "history", role: "assistant" as const, parts: [{ type: "text" as const, text: "Working" }] }];
  const session = createChatSession({
    initial: { streaming: true, messages: history },
    query: async () => ({}),
    action: () => held.promise,
  });
  session.changeDraft({ text: action.text, attachments: action.attachments, values: action.values });
  const sent = session.run(action);
  expect(session.getSnapshot().conversation.messages).toEqual(history);
  expect(session.getSnapshot().messages).toEqual(history);
  expect(session.getSnapshot().queuedFollowUps).toMatchObject([
    { prompt: action.text, attachments: [file], sending: true },
  ]);
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({
    revision: 1,
    snapshot: { queuedFollowUps: [{ id: "saved", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().queuedFollowUps).toHaveLength(1);
  expect(session.getSnapshot().queuedFollowUps?.[0]?.id).toBe("saved");
  held.resolve({});
  await sent;
  expect(session.getSnapshot().pending).toBeUndefined();
  expect(session.getSnapshot().queuedFollowUps).toHaveLength(1);
});

test("question replies do not create a pending queue or consume the ordinary draft", async () => {
  const held = deferred();
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: () => held.promise,
  });
  session.changeDraft({ text: action.text, attachments: action.attachments, values: action.values });
  const sent = session.run({ ...action, attachments: [], questionResponse: { callId: "q", answers: [["Yes"]] } });
  expect(session.getSnapshot().pending).toBeUndefined();
  held.resolve({});
  await sent;
  expect(session.getSnapshot().draft.text).toBe(action.text);
  expect(session.getSnapshot().draft.attachments).toEqual([file]);
});

test("a rejected queued send returns to the composer and leaves it if it arrives later", async () => {
  const saved: unknown[] = [];
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => {
      throw new Error("Could not send");
    },
    saveDraft: async (draft) => {
      saved.push(draft);
    },
  });
  // The composer clears its text on send but still holds the sent file.
  session.changeDraft({ text: "", attachments: [file], values: action.values });
  await expect(session.run(action)).rejects.toThrow("Could not send");
  expect(session.getSnapshot().draft).toEqual({ text: action.text, attachments: [file], values: action.values });
  expect(session.getSnapshot().pending?.[0]?.failure).toBe("Could not send");
  expect(session.getSnapshot().messages).toMatchObject([{ role: "user", delivery: "unsent" }]);
  await session.flushDraft();
  expect(saved.at(-1)).toEqual(session.getSnapshot().draft);
  session.accept({
    revision: 1,
    snapshot: { queuedFollowUps: [{ id: "delivered", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
  expect(session.getSnapshot().draft).toMatchObject({ text: "", attachments: [] });
});

test("identical queued sends claim separate receipts across refresh and canonical handoff", async () => {
  const session = createChatSession({
    initial: { streaming: true, messages: [] },
    query: async () => ({}),
    action: async () => ({}),
  });
  await session.run(action);
  await session.run(action);
  const first = { id: "queued-first", prompt: action.text, attachments: [file] };
  session.accept({ revision: 1, snapshot: { queuedFollowUps: [first] } });
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({ revision: 2, snapshot: { queuedFollowUps: [first] } });
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({
    revision: 3,
    snapshot: {
      queuedFollowUps: [],
      messages: [
        {
          id: "canonical-first",
          role: "user",
          parts: [
            { type: "text", text: action.text },
            { type: "file", fileId: file.id, filename: file.name, url: "" },
          ],
        },
      ],
    },
  });
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({ revision: 4, snapshot: { queuedFollowUps: [{ ...first, id: "queued-second" }] } });
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("a quickly consumed queue is acknowledged by canonical history, not an unrelated terminal response", async () => {
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => ({ snapshot: { messages: [], streaming: false } }),
  });
  await session.run(action);
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({
    revision: 1,
    snapshot: {
      messages: [
        {
          id: "consumed",
          role: "user",
          parts: [
            { type: "text", text: action.text },
            { type: "file", fileId: file.id, filename: file.name, url: "" },
          ],
        },
      ],
    },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
});

test("late delivery never offers delivered input for resubmission and keeps newer typing", async () => {
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => {
      throw new Error("Transport failed");
    },
  });
  session.changeDraft({
    text: "Newer body",
    attachments: [],
    values: { model: "A" },
  });
  await expect(session.run(action)).rejects.toThrow("Transport failed");
  expect(session.getSnapshot().pending?.[0]?.failure).toBe("Transport failed");
  session.accept({
    revision: 1,
    snapshot: { queuedFollowUps: [{ id: "delivered", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
  expect(session.getSnapshot().messages).toEqual([]);
  expect(session.getSnapshot().draft.text).toBe("Newer body");
});

test("queued receipt survives independent empty-queue and replaced canonical prompt events", async () => {
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => ({}),
  });
  await session.run(action);
  await session.run(action);
  session.accept({
    revision: 1,
    snapshot: { queuedFollowUps: [{ id: "first", prompt: action.text, attachments: [file] }] },
  });
  session.accept({ revision: 2, snapshot: { queuedFollowUps: [] } });
  expect(session.getSnapshot().pending).toHaveLength(1);
  const message = (id: string) => ({
    id,
    createdAt: 1234,
    role: "user" as const,
    parts: [
      { type: "text" as const, text: action.text },
      { type: "file" as const, fileId: file.id, filename: file.name, url: "" },
    ],
  });
  session.accept({ revision: 3, snapshot: { messages: [message("harness-first")] } });
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({ revision: 4, snapshot: { messages: [message("harness-replacement")] } });
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({
    revision: 5,
    snapshot: { queuedFollowUps: [{ id: "second", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("ordinary and queued input share one canonical acknowledgement owner", async () => {
  const session = createChatSession({ query: async () => ({}), action: async () => ({}) });
  await session.run(action);
  session.accept({ revision: 1, snapshot: { streaming: true, messages: [] } });
  await session.run(action);
  session.accept({
    revision: 2,
    snapshot: {
      messages: [
        {
          id: "first",
          role: "user",
          parts: [
            { type: "text", text: action.text },
            { type: "file", fileId: file.id, filename: file.name, url: "" },
          ],
        },
      ],
    },
  });
  expect(session.getSnapshot().pending).toHaveLength(1);
  expect(session.getSnapshot().pending?.[0]?.queue).toBe(true);
  session.accept({
    revision: 3,
    snapshot: { queuedFollowUps: [{ id: "second", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("an acknowledged queue receipt cannot steal the earlier ordinary input's delayed echo", async () => {
  const session = createChatSession({ query: async () => ({}), action: async () => ({}) });
  await session.run(action);
  session.accept({ revision: 1, snapshot: { streaming: true, messages: [] } });
  await session.run(action);
  session.accept({
    revision: 2,
    snapshot: { queuedFollowUps: [{ id: "later-queue", prompt: action.text, attachments: [file] }] },
  });
  expect(session.getSnapshot().pending).toHaveLength(1);
  expect(session.getSnapshot().pending?.[0]?.queue).toBe(false);
  session.accept({
    revision: 3,
    snapshot: {
      messages: [
        {
          id: "earlier-ordinary",
          role: "user",
          parts: [
            { type: "text", text: action.text },
            { type: "file", fileId: file.id, filename: file.name, url: "" },
          ],
        },
      ],
    },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("a repeated failed send keeps one receipt, which a late delivery still claims", async () => {
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => {
      throw new Error("Delivery uncertain");
    },
  });
  await session.run(action).catch(() => {});
  await session.run(action).catch(() => {});
  expect(session.getSnapshot().pending).toHaveLength(1);
  session.accept({
    revision: 1,
    snapshot: { queuedFollowUps: [{ id: "one", prompt: action.text, attachments: action.attachments }] },
  });
  expect(session.getSnapshot().pending).toBeUndefined();
});

test("dismissing an unsent message keeps the composer and shows its files", async () => {
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => {
      throw new Error("Could not send");
    },
  });
  session.changeDraft({ attachments: [file] });
  await expect(session.run(action)).rejects.toThrow("Could not send");
  const unrelated = { id: "file-B", name: "B.txt" };
  session.changeDraft({ text: "Keep typing", attachments: [file, unrelated] });
  const { draft, pending } = session.getSnapshot();
  // The failed input's file is back in the composer, so nothing stays hidden.
  expect(visibleChatDraftAttachments(draft.attachments, pending)).toEqual([file, unrelated]);
  session.dismissSubmission(session.getSnapshot().pending![0]!.message.id);
  const dismissed = session.getSnapshot();
  expect(dismissed.pending?.[0]?.failureDismissed).toBe(true);
  expect(dismissed.draft).toEqual(draft);
  expect(visibleChatDraftAttachments(dismissed.draft.attachments, dismissed.pending)).toEqual([file, unrelated]);
});

test("sending a returned message again replaces its failed copy", async () => {
  let fail = true;
  const session = createChatSession({
    initial: { streaming: true },
    query: async () => ({}),
    action: async () => {
      if (fail) throw new Error("Could not send");
      return {};
    },
  });
  await expect(session.run(action)).rejects.toThrow("Could not send");
  expect(session.getSnapshot().pending?.filter((item) => item.failure)).toHaveLength(1);
  fail = false;
  await session.run(action);
  expect(session.getSnapshot().pending?.some((item) => item.failure)).toBeFalsy();
});

test("an identical transcript echo cannot confirm an ordinary follow-up before its write settles", async () => {
  let reject!: (error: Error) => void;
  const response = new Promise((_, fail) => {
    reject = fail;
  });
  const session = createChatSession({ initial: { streaming: true }, query: async () => ({}), action: () => response });
  const sending = session.run(action);
  session.accept({
    revision: 1,
    snapshot: {
      messages: [
        {
          id: "other-tab",
          role: "user",
          parts: [
            { type: "text", text: action.text },
            { type: "file", fileId: file.id, filename: file.name, url: "" },
          ],
        },
      ],
    },
  });
  expect(session.getSnapshot().queuedFollowUps).toMatchObject([{ sending: true }]);
  reject(new Error("Could not queue follow-up"));
  await expect(sending).rejects.toThrow("Could not queue follow-up");
  expect(session.getSnapshot().draft).toMatchObject({ text: action.text, attachments: action.attachments });
  expect(session.getSnapshot().pending?.[0]?.failure).toBe("Could not queue follow-up");
  await session.dispose();
});

test("a held direct request never confirms a separate ordinary follow-up", async () => {
  let reject!: (error: Error) => void;
  const response = new Promise((_, fail) => {
    reject = fail;
  });
  const session = createChatSession({ initial: { streaming: true }, query: async () => ({}), action: () => response });
  const sending = session.run(action);
  session.accept({
    revision: 1,
    snapshot: {
      queuedFollowUps: [
        {
          id: "held-direct",
          prompt: action.text,
          attachments: action.attachments,
          steeringDelivery: { id: "other-delivery", runStartedAt: "run" },
        },
      ],
    },
  });
  reject(new Error("Could not queue follow-up"));
  await expect(sending).rejects.toThrow("Could not queue follow-up");
  expect(session.getSnapshot().draft).toMatchObject({ text: action.text, attachments: action.attachments });
  expect(session.getSnapshot().queuedFollowUps).toEqual([]);
  expect(session.getSnapshot().messages.filter((message) => message.delivery !== "unsent")).toMatchObject([
    { id: "other-delivery" },
  ]);
  await session.dispose();
});
