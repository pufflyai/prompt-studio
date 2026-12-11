import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { acceptInbound, type Binding, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import type { SlackMessage } from "./slack-ingress";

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
  const storage = createMemoryStorage({ indexes: inboxIndexes });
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

test("replaying a provider identity cannot execute it in a reset generation", async () => {
  const storage = createMemoryStorage({ indexes: inboxIndexes });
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
  const storage = createMemoryStorage({ indexes: inboxIndexes });
  await writeBinding(storage, binding);
  await writeBinding(storage, { ...binding, enabled: false, generation: 2 });
  expect(await acceptInbound(storage, root)).toBe("ignored");
  expect((await readInbound(storage, inboundId(root))).record.exists).toBe(false);
});

test("the bounded inbox defers a new event while still acknowledging a durable replay", async () => {
  const storage = createMemoryStorage({ indexes: inboxIndexes });
  await writeBinding(storage, binding);
  for (let index = 0; index < 100; index++) {
    const messageTs = `${1710000000 + index}.000001`;
    const disposition = await acceptInbound(storage, { ...root, messageTs, threadTs: messageTs });
    expect(disposition).toBe("persisted");
  }
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(
    await acceptInbound(storage, {
      ...root,
      messageTs: "1710000101.000001",
      threadTs: "1710000101.000001",
    }),
  ).toBe("retry");
});
