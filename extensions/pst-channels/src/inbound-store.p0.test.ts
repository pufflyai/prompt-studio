import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import {
  acceptInbound,
  type Binding,
  inboundId,
  inboxIndexes,
  pendingInbound,
  readInbound,
  writeBinding,
  writeInbound,
} from "./inbound-store";
import type { SlackMessage } from "./slack-ingress";
import { channelIndexes } from "./store";

const indexes = [...channelIndexes, ...inboxIndexes];

const binding: Binding = {
  schema: 1,
  enabled: true,
  generation: 1,
  teamId: "T123",
  appId: "A123",
  channelId: "C123",
  senderIds: ["U123"],
  harness: { harnessId: "test-harness" },
  workspaceId: "workspace-a",
};

const root: SlackMessage = {
  kind: "app_mention",
  eventId: "Ev123",
  teamId: "T123",
  appId: "A123",
  botUserId: "U999",
  channelId: "C123",
  senderId: "U123",
  messageTs: "1710000000.000001",
  threadTs: "1710000000.000001",
  text: "start task",
};
const reply: SlackMessage = {
  ...root,
  kind: "message",
  eventId: "Ev124",
  messageTs: "1710000001.000001",
  text: "follow up",
};

test("only an authorized mention starts a public-channel thread and replies link to it", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const event = { ...root, kind: "message" as const };
  expect(await acceptInbound(storage, event)).toBe("ignored");
  expect(await acceptInbound(storage, { ...root, senderId: "U456" })).toBe("ignored");
  expect(await acceptInbound(storage, reply)).toBe("ignored");
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(await acceptInbound(storage, reply)).toBe("persisted");

  const first = await readInbound(storage, inboundId(root));
  const continuation = await readInbound(storage, inboundId(reply));
  expect(continuation.value?.conversationId).toBe(first.value?.conversationId);
  expect(first.record.asset).not.toBeNull();
  expect(JSON.stringify(first.value)).not.toContain("start task");
});

test("a profile lookup changing on redelivery does not change Slack event identity", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  expect(await acceptInbound(storage, { ...root, senderName: "Sam" }, 1)).toBe("persisted");
  expect(await acceptInbound(storage, root, 1)).toBe("persisted");
  expect((await readInbound(storage, inboundId(root))).value?.senderName).toBe("Sam");
  expect(await acceptInbound(storage, { ...root, text: "different" }, 1)).toBe("ignored");
});

test("dispatches a thread in durable acceptance order when Slack redelivers an older message", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const laterReply = { ...reply, eventId: "Ev125", messageTs: "1710000002.000001" };
  for (const event of [root, laterReply, reply]) {
    expect(await acceptInbound(storage, event)).toBe("persisted");
  }
  const pending = await pendingInbound(storage, 10);
  expect(pending.records.map(({ fields }) => fields.id)).toEqual([root, laterReply, reply].map(inboundId));
});

test("asks Slack to retry a follow-up that arrives before a recent root", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const second = Math.floor(Date.now() / 1000) + 2;
  const threadTs = `${second}.000001`;
  const first = { ...root, threadTs, messageTs: threadTs };
  const follower = { ...reply, threadTs, messageTs: `${second}.000002` };
  expect(await acceptInbound(storage, follower)).toBe("retry");
  expect((await readInbound(storage, inboundId(follower))).value).toBeUndefined();
  expect(await acceptInbound(storage, first)).toBe("persisted");
  expect(await acceptInbound(storage, follower)).toBe("persisted");
});

test("concurrent first admissions each have a distinct accepted position", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const secondRoot = { ...root, eventId: "Ev125", threadTs: reply.messageTs, messageTs: reply.messageTs };
  const receipts = await Promise.all([acceptInbound(storage, root), acceptInbound(storage, secondRoot)]);
  expect(receipts).toContain("persisted");
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(await acceptInbound(storage, secondRoot)).toBe("persisted");
  const first = (await readInbound(storage, inboundId(root))).value!;
  const second = (await readInbound(storage, inboundId(secondRoot))).value!;
  expect(first.createdAt).not.toBe(second.createdAt);
});

test("replaying a provider identity cannot execute it in a reset generation", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  expect(await acceptInbound(storage, root)).toBe("persisted");
  const original = await readInbound(storage, inboundId(root));
  await writeBinding(storage, { ...binding, generation: 2 });
  expect(await acceptInbound(storage, { ...root, eventId: "Ev999" })).toBe("persisted");
  expect((await readInbound(storage, inboundId(root))).value).toEqual(original.value);
  expect(await acceptInbound(storage, reply)).toBe("persisted");
  const next = await readInbound(storage, inboundId(reply));
  expect(next.value?.generation).toBe(2);
  expect(next.value?.conversationId).not.toBe(original.value?.conversationId);
});

test("a disable that wins before persistence leaves admitted work fenced against its old binding", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  await writeBinding(storage, { ...binding, enabled: false, generation: 2 });
  expect(await acceptInbound(storage, root)).toBe("ignored");
  expect((await readInbound(storage, inboundId(root))).record.exists).toBe(false);
});

test("the bounded inbox defers a new event while still acknowledging a durable replay", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  for (let index = 0; index < 100; index++) {
    const messageTs = `${1710000000 + index}.000001`;
    const disposition = await acceptInbound(storage, { ...root, messageTs, threadTs: messageTs });
    expect(disposition).toBe("persisted");
  }
  expect(await acceptInbound(storage, root)).toBe("persisted");
  const deferred = { ...root, messageTs: "1710000101.000001", threadTs: "1710000101.000001" };
  const followUp = { ...reply, messageTs: "1710000102.000001", threadTs: deferred.threadTs };
  expect(await acceptInbound(storage, deferred)).toBe("retry");
  expect(await acceptInbound(storage, followUp)).toBe("retry");
  const accepted = await readInbound(storage, inboundId(root));
  await writeInbound(storage, accepted.record, { ...accepted.value!, status: "completed" });
  expect(await acceptInbound(storage, deferred)).toBe("persisted");
  const recent = await readInbound(storage, inboundId(deferred));
  await writeInbound(storage, recent.record, { ...recent.value!, status: "completed" });
  expect(await acceptInbound(storage, followUp)).toBe("persisted");
});

test("retired uncertain deliveries remain available without blocking new ingress", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  for (let index = 0; index < 100; index++) {
    const messageTs = `${1710000000 + index}.000001`;
    const event = { ...root, messageTs, threadTs: messageTs };
    expect(await acceptInbound(storage, event)).toBe("persisted");
    const saved = await readInbound(storage, inboundId(event));
    await writeInbound(storage, saved.record, { ...saved.value!, status: "uncertain" });
  }
  const fresh = { ...root, messageTs: "1710000101.000001", threadTs: "1710000101.000001" };
  expect(await acceptInbound(storage, fresh)).toBe("retry");
  await writeBinding(storage, { ...binding, generation: 2 });
  expect(await acceptInbound(storage, fresh)).toBe("persisted");
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("uncertain");
});

test("a mention in an existing thread follows only later authorized replies in that thread", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const tag = { ...reply, kind: "app_mention" as const, text: "<@U999> can you check?" };
  const later = { ...reply, messageTs: "1710000002.000001", eventId: "Ev125" };
  expect(await acceptInbound(storage, { ...tag, senderId: "U777" })).toBe("ignored");
  expect(await acceptInbound(storage, later)).toBe("ignored");
  expect(await acceptInbound(storage, tag)).toBe("persisted");
  expect(await acceptInbound(storage, { ...tag, kind: "message" })).toBe("persisted");
  expect(await acceptInbound(storage, { ...later, senderId: "U777" })).toBe("ignored");
  expect(await acceptInbound(storage, { ...later, messageTs: "1710000000.000002" })).toBe("ignored");
  expect(await acceptInbound(storage, { ...later, threadTs: "1700000000.000001" })).toBe("ignored");
  expect(await acceptInbound(storage, later)).toBe("persisted");
  expect((await pendingInbound(storage, 10)).records.map((row) => row.fields.id)).toEqual([tag, later].map(inboundId));
});

test("a recent reply in an old thread can arrive before its mention", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const seconds = Math.floor(Date.now() / 1000);
  const tag = { ...root, messageTs: `${seconds}.000002` };
  const follower = { ...reply, messageTs: `${seconds}.000003` };
  expect(await acceptInbound(storage, follower)).toBe("retry");
  expect(await acceptInbound(storage, tag)).toBe("persisted");
  expect(await acceptInbound(storage, { ...reply, messageTs: `${seconds}.000001` })).toBe("retry");
  expect(await acceptInbound(storage, follower)).toBe("persisted");
  expect((await pendingInbound(storage, 10)).records.map((row) => row.fields.id)).toEqual(
    [tag, follower].map(inboundId),
  );
});

test("a later mention does not discard an earlier reply still waiting on its root", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const seconds = Math.floor(Date.now() / 1000);
  const threadTs = `${seconds}.000001`;
  const start = { ...root, threadTs, messageTs: threadTs };
  const question = { ...reply, threadTs, messageTs: `${seconds}.000002` };
  const next = { ...root, eventId: "Ev125", threadTs, messageTs: `${seconds}.000003` };
  expect(await acceptInbound(storage, next)).toBe("persisted");
  expect(await acceptInbound(storage, question)).toBe("retry");
  expect(await acceptInbound(storage, start)).toBe("persisted");
  expect(await acceptInbound(storage, question)).toBe("persisted");
  expect((await pendingInbound(storage, 10)).records.map((row) => row.fields.id)).toEqual(
    [next, start, question].map(inboundId),
  );
});

test("an eligible mention retries during a Supervisor edit, while removals stay closed", async () => {
  const storage = createMemoryStorage({ indexes });
  const previous = { ...binding, agentTarget: { agentId: "project-agent", revision: "source:previous" } };
  const next = { ...binding, generation: 2, enabled: false };
  await writeBinding(storage, { ...next, pendingRetirement: { previous, enableAfterRetirement: false } });
  expect(await acceptInbound(storage, root)).toBe("ignored");
  await writeBinding(storage, { ...next, pendingRetirement: { previous, enableAfterRetirement: true } });
  expect(await acceptInbound(storage, root)).toBe("retry");
  expect(await acceptInbound(storage, { ...root, senderId: "U456" })).toBe("ignored");
  await writeBinding(storage, { ...next, enabled: true });
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect((await readInbound(storage, inboundId(root))).value?.generation).toBe(2);
});

test("only authorized oversized mentions get a diagnostic, without storing or running the payload", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  const large: SlackMessage = { ...root, tooLong: true, text: "[too long]" };
  expect(await acceptInbound(storage, { ...large, senderId: "U456" })).toBe("ignored");
  expect(await acceptInbound(storage, large)).toBe("persisted");
  const saved = await readInbound(storage, inboundId(root));
  expect(saved.value).toMatchObject({ status: "failed", diagnostic: "message_too_long" });
  expect(saved.record.asset).toBeNull();
  expect(await acceptInbound(storage, reply)).toBe("ignored");
  expect((await pendingInbound(storage, 10)).records).toHaveLength(0);
});

test("a full Supervisor backlog reserves admission for an independent Slack source", async () => {
  const storage = createMemoryStorage({ indexes });
  await writeBinding(storage, binding);
  await writeBinding(storage, {
    ...binding,
    channelId: "C456",
    agentTarget: { agentId: "agent", revision: "approved" },
  });
  const supervisor = (index: number) => {
    const messageTs = `${1710000000 + index}.000001`;
    return { ...root, channelId: "C456", eventId: `Ev${500 + index}`, messageTs, threadTs: messageTs };
  };
  for (let index = 0; index < 99; index++) expect(await acceptInbound(storage, supervisor(index))).toBe("persisted");
  const extra = await acceptInbound(storage, supervisor(99));
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(extra).toBe("retry");
  expect((await pendingInbound(storage, 100)).records).toHaveLength(100);
});
