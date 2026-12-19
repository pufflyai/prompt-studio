import { expect, test } from "bun:test";
import type { SessionMessage } from "pstdio-api-contracts";
import { recoverMessageSenders } from "./recover-message-senders";

const sender = { type: "session" as const, id: "source", name: "Release checks" };
const attributed = { ...sender, requestId: "receiver:1" };
const request = {
  session_id: "receiver",
  queue_position: 1,
  prompt: "Check",
  sender_json: { ...sender, afterTurn: 1 },
  created_at: new Date(50).toISOString(),
  steering_delivery_json: null,
};
const prompt = (id: string, createdAt?: number): SessionMessage => ({
  id,
  role: "user",
  createdAt,
  parts: [{ type: "text", text: "Check" }],
});

test("matching native text and a saved turn do not prove which request submitted it", () => {
  const old = prompt("old", 10);
  const delivered = prompt("delivered", 100);
  expect(recoverMessageSenders([old, delivered], [request])).toEqual([old, delivered]);
  expect(recoverMessageSenders([old], [request])).toEqual([old]);
});

test("native prompts without timestamps stay unattributed without exact request evidence", () => {
  const old = prompt("old");
  const delivered = prompt("delivered");
  expect(recoverMessageSenders([old, delivered], [request])).toEqual([old, delivered]);
  expect(recoverMessageSenders([old], [request])).toEqual([old]);
});

test("a host checkpoint keeps its exact request identity", () => {
  const delivered = { ...prompt("delivered"), sender: attributed };
  expect(recoverMessageSenders([delivered], [request])).toEqual([delivered]);
});

test("an ordinary native dispatch recovers only from an exact, unique request identifier", () => {
  const native = { ...prompt("native"), harnessRequestId: attributed.requestId };
  const unrelated = { ...prompt("other"), harnessRequestId: "receiver:2" };
  expect(recoverMessageSenders([unrelated, native], [request])).toEqual([unrelated, { ...native, sender: attributed }]);
  const repeated = { ...native, id: "duplicate" };
  expect(recoverMessageSenders([native, repeated], [request])).toEqual([native, repeated]);
});

test("uncertain steering restores attribution only for its confirmed delivery identity", () => {
  const old = prompt("old");
  const delivered = prompt("delivery");
  const held = { ...request, steering_delivery_json: { id: "delivery", runStartedAt: new Date(50).toISOString() } };
  expect(recoverMessageSenders([old, delivered], [held])).toEqual([old, { ...delivered, sender: attributed }]);
});

test("steering delivery identity survives native prompt text changes", () => {
  const delivered = prompt("delivery");
  const held = {
    ...request,
    prompt: "Check <session-attachments>pasted context",
    steering_delivery_json: { id: "delivery", runStartedAt: new Date(50).toISOString() },
  };
  expect(recoverMessageSenders([delivered], [held])).toEqual([{ ...delivered, sender: attributed }]);
});

test("duplicate steering delivery identities stay ambiguous even when one already has a sender", () => {
  const delivered = prompt("delivery");
  const known = { ...delivered, sender: attributed };
  const held = { ...request, steering_delivery_json: { id: "delivery", runStartedAt: new Date(50).toISOString() } };
  expect(recoverMessageSenders([known, delivered], [held])).toEqual([known, delivered]);
});

test("a live-delivered submission recovers the request it joined", () => {
  const delivered = prompt("delivery");
  const held = {
    ...request,
    queue_position: 7,
    steering_delivery_json: { id: "delivery", runStartedAt: new Date(50).toISOString(), requestPosition: 1 },
  };
  expect(recoverMessageSenders([delivered], [held])).toEqual([{ ...delivered, sender: attributed }]);
});
