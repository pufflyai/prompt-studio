import { expect, test } from "bun:test";
import type { Delivery, SlackStreamAction } from "./delivery";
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
