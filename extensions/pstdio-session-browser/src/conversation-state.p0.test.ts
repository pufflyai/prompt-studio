import { expect, test } from "bun:test";
import { conversationState } from "./conversation-state";

test("conversation steering availability clears explicitly without clearing request restrictions", () => {
  const queue = {
    activeRunStartedAt: "run",
    steeringAvailable: false,
    steeringUnavailableReason: "Harness cannot accept live input",
    requests: [
      {
        queuePosition: 1,
        revision: "r",
        prompt: "Next",
        model: null,
        params: {},
        attachments: [],
        steeringDelivery: null,
        steeringUnavailableReason: "Request delivery pending",
      },
    ],
  };
  const messages = [
    { id: "queued-prompt-s-1", role: "user" as const, parts: [{ type: "text" as const, text: "Next" }] },
  ];
  expect(conversationState("s", messages, queue).queueSteeringUnavailableReason).toBe(queue.steeringUnavailableReason);
  const available = conversationState("s", messages, {
    ...queue,
    steeringAvailable: true,
    steeringUnavailableReason: null,
  });
  expect(available.queueSteeringUnavailableReason).toBeNull();
  expect(available.queuedFollowUps[0]?.steeringUnavailableReason).toBe("Request delivery pending");
  expect(conversationState("s", messages, queue, "worker", true).queueSteeringUnavailableReason).toBe(
    "Live steering is unavailable on another device.",
  );
});

test("queue rows carry original revisions and files, and do not duplicate the transcript", () => {
  const state = conversationState(
    "s",
    [
      { id: "answer", role: "assistant", parts: [{ type: "text", text: "answer" }] },
      {
        id: "queued-prompt-s-7",
        role: "user",
        parts: [
          { type: "text", text: "next" },
          { type: "file", fileId: "file", filename: "notes", url: "file-url" },
        ],
      },
    ],
    {
      activeRunStartedAt: "run",
      steeringAvailable: true,
      steeringUnavailableReason: null,
      requests: [
        {
          queuePosition: 7,
          revision: "r7",
          prompt: "next",
          model: null,
          params: {},
          attachments: [{ file_id: "file" }],
          steeringDelivery: null,
        },
      ],
    },
  );
  expect(state.messages.map((m) => m.id)).toEqual(["answer"]);
  expect(state.queuedFollowUps[0]).toMatchObject({
    position: 7,
    revision: "r7",
    attachments: [{ id: "file", name: "notes", url: "file-url" }],
  });
});

test("accepted steering uses its native delivery identity exactly once", () => {
  const state = conversationState(
    "s",
    [
      { id: "delivery", role: "user", parts: [{ type: "text", text: "next" }] },
      { id: "queued-prompt-s-2", role: "user", parts: [{ type: "text", text: "next" }] },
    ],
    {
      activeRunStartedAt: "run",
      steeringAvailable: true,
      steeringUnavailableReason: null,
      requests: [
        {
          queuePosition: 2,
          revision: "r",
          prompt: "next",
          model: null,
          params: {},
          attachments: [],
          steeringDelivery: { id: "delivery", runStartedAt: "run" },
        },
      ],
    },
  );
  expect(state.messages.map((m) => m.id)).toEqual(["delivery"]);
  expect(state.queuedFollowUps).toEqual([]);
});

test("an incomplete native echo leaves the sent files in the held queue entry", () => {
  const file = { type: "file" as const, fileId: "A", filename: "A.txt", url: "/A" };
  const sender = { type: "user" as const, id: "reader", name: "Reader", requestId: "steered" };
  const state = conversationState(
    "s",
    [
      { id: "delivery", role: "user", sender, parts: [{ type: "text", text: "next" }] },
      { id: "queued-prompt-s-2", role: "user", sender, parts: [{ type: "text", text: "next" }, file] },
    ],
    {
      activeRunStartedAt: "run",
      steeringAvailable: true,
      steeringUnavailableReason: null,
      requests: [
        {
          queuePosition: 2,
          revision: "r",
          prompt: "next",
          model: null,
          params: {},
          attachments: [{ file_id: "A" }],
          steeringDelivery: { id: "delivery", runStartedAt: "run" },
        },
      ],
    },
  );
  expect(state.messages).toEqual([]);
  expect(state.queuedFollowUps).toMatchObject([{ attachments: [{ id: "A", url: "/A" }] }]);
});

test("a held send stays in the queue until its native message arrives", () => {
  const state = conversationState(
    "s",
    [{ id: "queued-prompt-s-2", role: "user", parts: [{ type: "text", text: "next" }] }],
    {
      activeRunStartedAt: "run",
      steeringAvailable: true,
      steeringUnavailableReason: null,
      requests: [
        {
          queuePosition: 2,
          revision: "r",
          prompt: "next",
          model: null,
          params: {},
          attachments: [],
          steeringDelivery: { id: "delivery", runStartedAt: "run" },
        },
      ],
    },
  );
  expect(state.messages).toEqual([]);
  expect(state.queuedFollowUps).toMatchObject([{ prompt: "next", steeringDelivery: { id: "delivery" } }]);
});

test("a delayed queue snapshot skips the delivered request and keeps identical pending prompts", () => {
  const prompt = {
    role: "user" as const,
    parts: [{ type: "text" as const, text: "Continue" }],
    sender: { type: "user" as const, id: "reader", name: "Reader", requestId: "delivered" },
  };
  const state = conversationState("s", [
    { ...prompt, id: "native-id" },
    { ...prompt, id: "queued-prompt-s-1" },
    { ...prompt, id: "queued-prompt-s-2", sender: { ...prompt.sender, requestId: "pending" } },
  ]);
  expect(state.messages.map(({ id }) => id)).toEqual(["native-id"]);
  expect(state.queuedFollowUps.map(({ position }) => position)).toEqual([2]);
});

test("a senderless queue preview uses the same identity as its delivered request", () => {
  const prompt = { role: "user" as const, parts: [{ type: "text" as const, text: "Continue" }] };
  const state = conversationState("s", [
    { ...prompt, id: "native-id", sender: { type: "user", id: "reader", name: "Reader", requestId: "s:1" } },
    { ...prompt, id: "queued-prompt-s-1" },
    { ...prompt, id: "queued-prompt-s-2" },
  ]);
  expect(state.queuedFollowUps.map(({ position }) => position)).toEqual([2]);
});
