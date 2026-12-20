import { expect, test } from "bun:test";
import type { Delivery, SlackStreamAction } from "./delivery";
import { planEarlierReplySegments } from "./reply-segments";
import { reconcileSlackStream } from "./reply-stream";

const messageId = "1710000000.123456";
const input = { conversationId: "conversation", requestId: "request", recipientId: "U123", text: "x".repeat(3_100) };
const delivered = { status: "delivered", receipt: messageId, retryAt: null } as const;
type StepReceipt = Pick<Delivery, "status" | "receipt" | "retryAt">;

test("resumes a confirmed stream at the first unconfirmed segment and closes the same Slack message", async () => {
  const saved = new Map<string, StepReceipt>();
  const attempts: SlackStreamAction[] = [];
  const interrupted = await reconcileSlackStream({
    ...input,
    async dispatch({ id, action }) {
      if (action.kind === "append") return;
      attempts.push(action);
      saved.set(id, delivered);
      return delivered;
    },
  });
  expect(interrupted).toBe("pending");
  const completed = await reconcileSlackStream({
    ...input,
    async dispatch({ id, action }) {
      const confirmed = saved.get(id);
      if (confirmed) return confirmed;
      attempts.push(action);
      saved.set(id, delivered);
      return delivered;
    },
  });
  expect(completed).toBe("delivered");
  expect(attempts.map(({ kind }) => kind)).toEqual(["start", "append", "stop"]);
  expect(attempts[1]).toEqual({ kind: "append", messageId, text: "x".repeat(100) });
  expect(attempts[2]).toEqual({ kind: "stop", messageId });
});

test("halts before an ambiguous append and never opens a replacement stream", async () => {
  const requests: string[] = [];
  const actual = await reconcileSlackStream({
    ...input,
    async dispatch({ action }) {
      requests.push(action.kind);
      return action.kind === "start" ? delivered : { status: "sending", receipt: null, retryAt: null };
    },
  });
  expect(actual).toBe("uncertain");
  expect(requests).toEqual(["start", "append"]);
});

// A stream started before Channels rewrote Prompt Studio links: its split and text predate the rewrite.
const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner";
const path = `/projects/planner/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;
const upgraded = { ...input, text: `Filed [PS-7](${path}). ${"a".repeat(3_000 - 16 - path.length)}${"b".repeat(51)}` };
const digest = (action: SlackStreamAction) => Bun.CryptoHasher.hash("sha256", JSON.stringify(action), "hex");

test.each([
  "earlier",
  "mismatched",
] as const)("a stream started before an upgrade finishes with its original split and text (%s)", async (staged) => {
  const earlier = planEarlierReplySegments(upgraded.conversationId, upgraded.requestId, upgraded.text);
  expect(earlier.map(({ text }) => text.length)).toEqual([3_000, 51]);
  const start: SlackStreamAction = { kind: "start", recipientId: input.recipientId, text: earlier[0]!.text };
  const attempts: SlackStreamAction[] = [];
  const outcome = await reconcileSlackStream({
    ...upgraded,
    async stagedDigest(id) {
      if (id !== earlier[0]!.id) return;
      return staged === "earlier" ? digest(start) : digest({ ...start, text: "other" });
    },
    async dispatch({ action }) {
      attempts.push(action);
      return delivered;
    },
  });
  if (staged === "mismatched") {
    // A staged start that matches neither split is never replaced or counted as the reply.
    expect(outcome).toBe("uncertain");
    expect(attempts).toEqual([]);
    return;
  }
  expect(outcome).toBe("delivered");
  expect(attempts).toEqual([start, { kind: "append", messageId, text: "b".repeat(51) }, { kind: "stop", messageId }]);
});

test.each([0, 1])("a legacy page link in staged stream segment %i keeps the earlier text", async (index) => {
  const prefix = "x".repeat(3000 * index);
  const tail = "a".repeat(3100);
  const legacy = path.replace("pst%3A", "pstdio%3A");
  const stagedText = `${prefix}PS-7 ${tail}`;
  const steps = planEarlierReplySegments(input.conversationId, input.requestId, stagedText);
  const staged = new Map(
    steps
      .slice(0, index + 1)
      .map(({ id, text }, i) => [
        id,
        digest(i ? { kind: "append", messageId, text } : { kind: "start", recipientId: input.recipientId, text }),
      ]),
  );
  const attempts: SlackStreamAction[] = [];
  const outcome = await reconcileSlackStream({
    ...input,
    text: `${prefix}[PS-7](${legacy}) ${tail}`,
    stagedDigest: async (id) => staged.get(id),
    async dispatch({ action }) {
      attempts.push(action);
      return delivered;
    },
  });
  expect(outcome).toBe("delivered");
  expect(attempts.map((action) => ("text" in action ? action.text : "")).join("")).toBe(stagedText);
  expect(attempts.at(-1)).toEqual({ kind: "stop", messageId });
});
