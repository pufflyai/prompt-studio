import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentStateView, openProjectAgent } from "./agent-directory";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { createAgent, readIdentity } from "./profiles";
import { agentKey } from "./storage";
import { views } from "./views";

const input = {
  name: "Project agent",
  identity: "Approved instructions",
  harness: { harnessId: "fixture.agent" },
  workspaceId: "w",
};
async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex]);
  const context = () =>
    makeCommandContext({
      storage,
      params: {},
      projectId: "p",
      overrides: {
        extensionId: "pstdio.agents",
        account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
        workspaces: {
          get: async () => ({ id: "w", projectId: "p", rootPath: "/workspace" }),
          getCapacity: async () => ({ deviceId: "d", deviceName: "Local", activeCount: 0, limit: null }),
        },
      },
    });
  return { storage, ctx: context(), context };
}

test("concurrent creation from independent callers publishes only one project agent and its initial documents", async () => {
  const f = await fixture();
  const commit = f.storage.records.commit.bind(f.storage.records);
  const entered = Promise.withResolvers<void>();
  let count = 0;
  f.storage.records.commit = async (group) => {
    if (++count === 2) entered.resolve();
    await entered.promise;
    return commit(group);
  };
  const results = await Promise.allSettled([
    createAgent(f.ctx, input),
    createAgent(f.context(), { ...input, name: "Competing agent", identity: "Other instructions" }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  const profiles = await f.storage.records.query({ index: "agents", fields: ["id"] });
  expect(profiles.records).toHaveLength(1);
  expect((await f.storage.records.query({ index: "memory-revisions" })).records).toHaveLength(1);
  const winner = results.find((r) => r.status === "fulfilled");
  if (winner?.status !== "fulfilled") throw new Error("Missing winning agent");
  expect((await readIdentity(f.storage, winner.value.id)).markdown).toBe(
    winner.value.name === input.name ? input.identity : "Other instructions",
  );
});

test("an existing sole legacy profile on another device blocks creation without changing its saved authority", async () => {
  const f = await fixture();
  const original = await createAgent(f.ctx, input);
  const legacy = await seedLegacyAgent(f.ctx, original, {
    id: "legacy",
    name: "Saved agent",
    identity: "Keep me",
    deviceId: "other-device",
  });
  const recordId = f.storage.records.id(agentKey(original.id));
  await f.storage.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId, deleted: true }] });
  const saved = await f.storage.records.read(f.storage.records.id(agentKey(legacy.id)));
  await expect(createAgent(f.context(), input)).rejects.toThrow("already has an agent");
  expect(await f.storage.records.read(saved.recordId)).toEqual(saved);
  expect((await readIdentity(f.storage, legacy.id)).markdown).toBe("Keep me");
});

test("legacy multiple profiles remain intact and cannot acquire another profile", async () => {
  const f = await fixture();
  const first = await createAgent(f.ctx, input);
  const second = await seedLegacyAgent(f.ctx, first, {
    id: "legacy",
    name: "Saved second",
    identity: "Second authority",
  });
  const before = await Promise.all(
    [first, second].map((a) => f.storage.records.read(f.storage.records.id(agentKey(a.id)))),
  );
  await expect(createAgent(f.context(), input)).rejects.toThrow("already has");
  expect(await Promise.all(before.map((r) => f.storage.records.read(r.recordId)))).toEqual(before);
  expect((await readIdentity(f.storage, first.id)).markdown).toBe(input.identity);
  expect((await readIdentity(f.storage, second.id)).markdown).toBe("Second authority");
});

async function actions(ctx: Awaited<ReturnType<typeof fixture>>["ctx"]) {
  const table = views.find((v) => v.id === "agents")!;
  const header = "header" in table ? views.find((v) => v.id === table.header?.view.id) : undefined;
  if (header?.body.kind !== "actionBar") throw new Error("Missing native agent header");
  return (await header.body.query(ctx)).items;
}

test("native project actions offer setup only while empty and opening after the sole agent is saved", async () => {
  const f = await fixture();
  expect((await actions(f.ctx)).map((a) => a.id)).toEqual(["setup-agent"]);
  const agent = await createAgent(f.ctx, input);
  const saved = await actions(f.ctx);
  expect(saved.map((a) => a.id)).toEqual(["open-agent"]);
  expect(saved[0]).toMatchObject({ action: { kind: "page", resource: { id: agent.id } } });
});

test("native legacy multiple-profile actions offer no additional creation or arbitrary selection", async () => {
  const f = await fixture();
  const first = await createAgent(f.ctx, input);
  await seedLegacyAgent(f.ctx, first, { id: "legacy", name: "Saved second", identity: "Second authority" });
  expect(await actions(f.ctx)).toEqual([]);
});

test("owner recreation after a singleton tombstone preserves its earlier document revisions", async () => {
  const f = await fixture();
  const original = await createAgent(f.ctx, input);
  const recordId = f.storage.records.id(agentKey(original.id));
  const record = await f.storage.records.read(recordId);
  await f.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId, expectedRevision: record.revision, deleted: true }],
  });
  const recreated = await createAgent(f.context(), { ...input, identity: "New approved instructions" });
  expect(recreated.id).toBe(original.id);
  expect(recreated.identityRevision).not.toBe(original.identityRevision);
  expect((await readIdentity(f.storage, original.id, original.identityRevision)).markdown).toBe(input.identity);
  expect((await readIdentity(f.storage, recreated.id)).markdown).toBe("New approved instructions");
});

test("native opening respects assigned-device access and retains On/Off on the sole-agent page", async () => {
  const f = await fixture();
  const targets: unknown[] = [];
  f.ctx.navigation.open = (target) => {
    targets.push(target);
  };
  await openProjectAgent.run(f.ctx, {});
  expect(targets.pop()).toMatchObject({ kind: "command", target: { command: { id: "create" } } });
  const agent = await createAgent(f.ctx, input);
  await openProjectAgent.run(f.ctx, {});
  expect(targets.pop()).toMatchObject({ kind: "page", resource: { id: agent.id } });
  const renderer = { resource: { id: agent.id } } as never;
  expect((await agentStateView.body.query(f.ctx, { renderer })).params[0]).toMatchObject({
    type: "boolean",
    defaultValue: true,
  });
  await agentStateView.body.onValueChange(f.ctx, { renderer, controlId: "enabled", value: false, values: {} });
  expect((await agentStateView.body.query(f.ctx, { renderer })).params[0]).toMatchObject({ defaultValue: false });
  await expect(createAgent(f.context(), input)).rejects.toThrow("already has an agent");
  const recordId = f.storage.records.id(agentKey(agent.id));
  await f.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId, set: { "/deviceId": "other" } }],
  });
  expect(await actions(f.ctx)).toEqual([]);
  await expect(openProjectAgent.run(f.ctx, {})).rejects.toThrow("Use the device that owns this agent");
});
