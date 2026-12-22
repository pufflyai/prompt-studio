import { expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { channelsStorage } from "./channels-storage.fixture";
import { channelCommands } from "./commands";
import type { Delivery } from "./delivery";
import {
  type Connection,
  deliveryJournal,
  listDeliveries,
  readConnection,
  readDeliveryText,
  readDestination,
  stageDelivery,
  writeConnection,
  writeDestination,
} from "./store";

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
  const storage = channelsStorage();
  await Promise.all([
    stageDelivery(storage, pending, "original text"),
    stageDelivery(storage, pending, "original text"),
  ]);
  const { rows: records } = await listDeliveries(storage);
  expect(records).toHaveLength(1);
  expect(records[0]?.fields).toMatchObject({ destination: "updates", status: "queued" });
  expect(JSON.stringify(await deliveryJournal(storage).read(pending.id))).not.toContain("original text");
  const record = await storage.records.get(projectRecordId(storage.records.projectId, `delivery/${pending.id}`));
  expect(record?.value.$asset).toBeTruthy();
  expect(await readDeliveryText(storage, pending)).toBe("original text");
  await expect(stageDelivery(storage, pending, "edited text")).rejects.toThrow("delivery key");
  await expect(
    stageDelivery(storage, { ...pending, target: { ...pending.target, channelId: "C456" } }, "original text"),
  ).rejects.toThrow("delivery key");
});

test("qualified commands deny production sends, test posts, and retries before touching storage or transport", async () => {
  const storage = channelsStorage();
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
  await expect(channelCommands.send.run(ctx, params)).rejects.toMatchObject(unavailable);
  await expect(channelCommands.testDestination.run(ctx, params)).rejects.toMatchObject(unavailable);
  await expect(channelCommands.retryDelivery.run(ctx, { id: pending.id })).rejects.toMatchObject(unavailable);
  expect((await listDeliveries(storage)).rows).toHaveLength(0);
});

test("an unsupported storage version remains intact when this version reads it", async () => {
  const storage = channelsStorage();
  const recordId = projectRecordId(storage.records.projectId, `delivery/${pending.id}`);
  const original = { schema: 2, newField: "preserve" };
  await storage.records.commit({
    operationId: storage.records.ids.create(),
    edits: [{ id: recordId, kind: "deliveries", replace: original }],
  });
  await expect(stageDelivery(storage, pending, "original text")).rejects.toThrow("unsupported storage");
  expect((await storage.records.get(recordId))?.value).toEqual(original);
});

test("destination listing continues past the first fifty aliases", async () => {
  const storage = channelsStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  for (let index = 0; index < 51; index++) {
    const alias = `destination-${String(index).padStart(2, "0")}`;
    const { record } = await readDestination(storage, alias);
    await writeDestination(storage, record, { schema: 1, alias, teamId: "T123", channelId: "C123" });
  }
  const first = await channelCommands.destinations.run(ctx, {});
  expect(first.items).toHaveLength(50);
  expect(first.nextCursor).not.toBeNull();
  const second = await channelCommands.destinations.run(ctx, { cursor: first.nextCursor! });
  expect(second.items).toMatchObject([{ alias: "destination-50" }]);
  expect(second.nextCursor).toBeNull();
});

test("a destination response keeps its original revision when another edit follows the change event", async () => {
  const storage = channelsStorage();
  const connection: Connection = {
    schema: 1,
    teamId: "T123",
    workspaceId: "local",
    deviceId: "local",
    desired: false,
    generation: 1,
    health: "stopped",
    runId: null,
  };
  await writeConnection(storage, (await readConnection(storage)).record, connection);
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "test-project",
      invocation: {
        authority: {
          version: 1,
          projectId: "test-project",
          deviceId: connection.deviceId,
          subject: { kind: "human", principalId: "owner" },
        },
      },
      events: {
        async emit() {
          const { record, value } = await readDestination(storage, "updates");
          await writeDestination(storage, record, { ...value!, channelId: "C456" });
          return { delivered: 0, failed: 0 };
        },
      },
    },
  });
  const created = await channelCommands.createDestination.run(ctx, { alias: "updates", channelId: "C123" });
  const current = await readDestination(storage, "updates");
  expect(created.channelId).toBe("C123");
  expect(current.value?.channelId).toBe("C456");
  expect(created.revision).not.toBe(current.record.revision);
});
