import { expect, test } from "bun:test";
import type { AutomationRun } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { channelCommands } from "./commands";
import { connectionCommands } from "./connection";
import type { Delivery } from "./delivery";
import {
  type Connection,
  channelIndexes,
  deliveryJournal,
  readConnection,
  stageDelivery,
  writeConnection,
} from "./store";

const baseConnection: Connection = {
  schema: 1,
  teamId: "T123",
  workspaceId: "local-workspace",
  deviceId: "local-device",
  desired: true,
  generation: 1,
  health: "offline",
  runId: "terminal",
};

const automationRun = (id: string, status: AutomationRun["status"]): AutomationRun => ({
  id,
  status,
  commandId: "pstdio.channels.command.supervise",
  projectId: "proj-1",
  createdAt: new Date().toISOString(),
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
});

const setup = async (value: Connection) => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  await writeConnection(storage, (await readConnection(storage)).record, value);
  const runs: string[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        getCapacity: async () => ({ deviceId: value.deviceId, deviceName: "Local", activeCount: 0, limit: 1 }),
        list: async () => [{ id: value.workspaceId, isDefault: true, rootPath: "/test", executionKind: "local" }],
      },
      automation: {
        async get(id) {
          return automationRun(id, id === "terminal" ? "succeeded" : "running");
        },
        async enqueue({ key }) {
          runs.push(key);
          return automationRun(key, "queued");
        },
      },
    },
  });
  return { ctx, storage, runs };
};

test("an enabled connection with a finished offline worker starts a fresh generation", async () => {
  for (const command of [connectionCommands.start, connectionCommands.reconcile]) {
    const { ctx, storage, runs } = await setup(baseConnection);
    await command.run(ctx, {});
    expect(runs).toEqual(["slack:2"]);
    const state = (await readConnection(storage)).value;
    expect(state).toMatchObject({ runId: "slack:2", generation: 2, health: "queued" });
    await connectionCommands.start.run(ctx, {});
    expect(runs).toEqual(["slack:2"]);
  }
});

test("reconciliation finishes an interrupted stop without starting a gateway", async () => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, desired: false, health: "verified" });
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ desired: false, runId: null, health: "stopped" });
  expect(runs).toEqual([]);
});

test("reconciliation marks a stranded send uncertain and rejects an invalid disposition", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, desired: false, health: "stopped", runId: null });
  const delivery: Delivery = {
    id: "interrupted",
    revision: 1,
    destination: "updates",
    target: { teamId: "T123", channelId: "C123", generation: 1 },
    grantId: "test-grant",
    status: "sending",
    attempts: 1,
    receipt: null,
    error: null,
    retryAt: null,
    createdAt: 0,
  };
  await stageDelivery(storage, delivery, "synthetic message");
  await connectionCommands.reconcile.run(ctx, {});
  expect(await deliveryJournal(storage).read(delivery.id)).toMatchObject({ status: "uncertain", revision: 2 });
  await expect(
    channelCommands.resolve.run(ctx, { id: delivery.id, revision: 2, decision: "mistyped" }),
  ).rejects.toThrow("Choose");
  expect(await deliveryJournal(storage).read(delivery.id)).toMatchObject({ status: "uncertain", revision: 2 });
});
