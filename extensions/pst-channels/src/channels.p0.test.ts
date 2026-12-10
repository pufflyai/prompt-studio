import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { channelCommands } from "./commands";
import type { Delivery } from "./delivery";
import { channelIndexes, deliveryJournal, listDeliveries, readDeliveryText, stageDelivery } from "./store";

const pending: Delivery = {
  id: "idem-1",
  revision: 1,
  destination: "updates",
  target: { teamId: "T123", channelId: "C123", generation: 1 },
  grantId: "grant-1",
  status: "queued",
  attempts: 0,
  receipt: null,
  error: null,
  retryAt: null,
  createdAt: 0,
};

test("a delivery publishes a file reference and keeps its original payload and target when replayed", async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  await Promise.all([
    stageDelivery(storage, pending, "original text"),
    stageDelivery(storage, pending, "original text"),
  ]);
  const { records } = await listDeliveries(storage);
  expect(records).toHaveLength(1);
  expect(records[0]?.fields).toMatchObject({ destination: "updates", status: "queued" });
  expect(JSON.stringify(await deliveryJournal(storage).read(pending.id))).not.toContain("original text");
  expect(await readDeliveryText(storage, pending)).toBe("original text");
  await expect(stageDelivery(storage, pending, "edited text")).rejects.toThrow("delivery key");
  await expect(
    stageDelivery(storage, { ...pending, target: { ...pending.target, channelId: "C456" } }, "original text"),
  ).rejects.toThrow("delivery key");
});

test("qualified commands deny production sends, test posts, and retries before touching storage or transport", async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  const params = { destination: "updates", key: "key", authorizationGrant: "forged", message: "do not send" };
  const ctx = makeCommandContext({
    storage,
    params,
    overrides: {
      source: "automation",
      invocation: { source: "automation", metadata: { verifiedGrant: "forged", principalId: "owner" } },
      process: {
        spawn: () => {
          throw new Error("transport must not start");
        },
      },
    },
  });
  const unavailable = { code: "capability_unavailable" };
  expect(() => channelCommands.send.run(ctx, params)).toThrow(expect.objectContaining(unavailable));
  expect(() => channelCommands.testDestination.run(ctx, params)).toThrow(expect.objectContaining(unavailable));
  expect(() => channelCommands.retryDelivery.run(ctx, { id: pending.id })).toThrow(
    expect.objectContaining(unavailable),
  );
  expect((await listDeliveries(storage)).records).toHaveLength(0);
});
