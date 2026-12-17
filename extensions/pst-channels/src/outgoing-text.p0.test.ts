import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import type { Delivery } from "./delivery";
import { planReplySegments } from "./reply-segments";
import { channelIndexes, readDeliveryText, readOutgoingText, stageDelivery } from "./store";

const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner";
const path = `/projects/planner/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;
const delivery = (id: string, extra: Partial<Delivery> = {}): Delivery => ({
  id,
  revision: 1,
  destination: "C1",
  target: { teamId: "T1", channelId: "C1", generation: 1 },
  grantId: "grant",
  status: "queued",
  attempts: 0,
  receipt: null,
  error: null,
  retryAt: null,
  createdAt: 0,
  ...extra,
});

test("a posted message gets its ticket links rewritten once, when it is sent", async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  await stageDelivery(storage, delivery("alert"), `Review [PS-7](${path}).`);
  expect(await readOutgoingText(storage, { id: "alert" })).toBe(`Review [PS-7](${ticket}).`);
  // The stored text, which later steps compare with the answer, is unchanged.
  expect(await readDeliveryText(storage, { id: "alert" })).toBe(`Review [PS-7](${path}).`);
});

test("segments of a long reply are sent as split, without a second rewrite", async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  // The second segment continues a code block that quotes a dashboard path.
  const reply = `~~~\n${"c".repeat(2_990)}\n${path}\n~~~\nFiled [PS-7](${path}).`;
  const segments = planReplySegments("thread", "request", reply);
  expect(segments.length).toBe(2);
  for (const segment of segments) {
    await stageDelivery(storage, delivery(segment.id, { linksRewritten: true }), segment.text);
    expect(await readOutgoingText(storage, segment)).toBe(segment.text);
  }
  // The quoted path keeps its text across the split, and the link after the block opens the ticket.
  const sent = segments.map((segment) => segment.text);
  expect(sent.join("")).toBe(reply.replace(`Filed [PS-7](${path})`, `Filed [PS-7](${ticket})`));
  expect(sent.at(-1)).toEndWith(`~~~\nFiled [PS-7](${ticket}).`);
});
