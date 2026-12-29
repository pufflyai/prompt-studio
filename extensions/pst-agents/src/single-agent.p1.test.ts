import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";

import extension from "../extension";
import { activityPage, ensureSupervisor, openProjectAgent } from "./agent-directory";

import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { createAgent, projectSupervisor, readIdentity } from "./profiles";
import { routineIndex } from "./routine-indexes";
import { agentKey } from "./storage";
import { supervisorInstructions } from "./supervisor-defaults";

const input = {
  name: "Project agent",
  identity: "Approved instructions",
  harness: { harnessId: "pstdio.harness-codex.harness.codex" },
  workspaceId: "w",
};
async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, routineIndex]);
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
          getDefault: async () => ({ id: "w", projectId: "p", rootPath: "/workspace" }),
          getDevice: async () => ({ deviceId: "d", deviceName: "Local" }),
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
  expect(winner.value.name).toBe("supervisor");
  expect((await readIdentity(f.storage, winner.value.id)).markdown).toBe(
    results[0]?.status === "fulfilled" ? input.identity : "Other instructions",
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
  await expect(createAgent(f.context(), input)).rejects.toThrow("already has Supervisor");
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

test("Supervisor navigation is self-contained without Home or the old directory", () => {
  const pages = extension.pages ?? [];
  expect(pages.map((page) => page.path)).not.toContain("persistent-agents");
  expect(pages.map((page) => page.path)).toEqual(expect.arrayContaining(["activity", "agent", "settings"]));
  expect(activityPage).not.toHaveProperty("parent");
  for (const page of pages) if (page.id !== activityPage.id) expect(page).toMatchObject({ parent: activityPage.ref });
});

async function navigation(ctx: Awaited<ReturnType<typeof fixture>>["ctx"]) {
  const tree = extension.views.find((v) => v.id === "supervisor-navigation")!;
  if (tree.body.kind !== "tree") throw new Error("Missing Supervisor navigation");
  return (await tree.body.body(ctx, { renderer: { rendererId: tree.id } }))[0]?.nodes[0]?.children;
}

test("Activity is available before first open and remains alongside the saved settings", async () => {
  const f = await fixture();
  expect(await navigation(f.ctx)).toMatchObject([
    { id: "activity", label: { default: "Activity" }, target: { kind: "command" } },
  ]);
  const first = await createAgent(f.ctx, input);
  await seedLegacyAgent(f.ctx, first, { id: "legacy", name: "Saved second", identity: "Second authority" });
  expect(await navigation(f.ctx)).toMatchObject([
    { id: "activity", target: { page: activityPage.ref }, resource: { id: first.id } },
    { id: "instructions" },
    { id: "memory" },
    { id: "routines" },
  ]);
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
  expect(targets.pop()).toMatchObject({ kind: "page", page: { id: "activity" } });
  const agent = await createAgent(f.ctx, input);
  await openProjectAgent.run(f.ctx, {});
  expect(targets.pop()).toMatchObject({ kind: "page", page: activityPage.ref });
  const renderer = { resource: { id: agent.id } } as never;
  const state = extension.views.find((view) => view.id === "agent-state")?.body;
  if (state?.kind !== "controls" || !state.onValueChange) throw new Error("Missing the Supervisor switch");
  expect((await state.query(f.ctx, { renderer })).params?.[0]).toMatchObject({ defaultValue: true });
  await state.onValueChange(f.ctx, { renderer, controlId: "enabled", value: false, values: {} });
  expect((await state.query(f.ctx, { renderer })).params?.[0]).toMatchObject({ defaultValue: false });
  await expect(createAgent(f.context(), input)).rejects.toThrow("already has Supervisor");
  const recordId = f.storage.records.id(agentKey(agent.id));
  await f.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId, set: { "/deviceId": "other" } }],
  });
  await expect(openProjectAgent.run(f.ctx, {})).rejects.toThrow("Use the device that runs Supervisor");
  await expect(ensureSupervisor.run(f.ctx, {})).rejects.toThrow("device");
  expect(await navigation(f.ctx)).toBeUndefined();
  await f.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId, set: { "/deviceId": "d", "/deleting": true } }],
  });
  await expect(ensureSupervisor.run(f.ctx, {})).rejects.toThrow("deleting");
});

test("Activity creates Supervisor once with project defaults and leaves checks paused", async () => {
  const f = await fixture();
  expect(await ensureSupervisor.run(f.ctx, {})).toBeNull();
  const harness = { ...input.harness, model: "small", params: { effort: "high" } };
  const [id, other] = await Promise.all([
    ensureSupervisor.run(f.ctx, { harness }),
    ensureSupervisor.run(f.context(), { harness }),
  ]);
  expect(id).toBeTruthy();
  expect(other).toBe(id);
  expect(await ensureSupervisor.run(f.ctx, { harness: { harnessId: "different" } })).toBe(id);
  expect(await projectSupervisor(f.storage)).toMatchObject({ id, harness, workspaceId: "w" });
  expect((await readIdentity(f.storage, id!)).markdown).toBe(supervisorInstructions);
  expect((await f.storage.records.query({ index: "agents" })).records).toHaveLength(1);
  const checks = await f.storage.records.query({ index: "routines", fields: ["enabled"] });
  expect(checks.records.map((row) => row.fields.enabled)).toEqual([false, false]);
});

test("setup rejects configurations that cannot launch from the project folder", async () => {
  const f = await fixture();
  await expect(createAgent(f.ctx, { ...input, workspaceId: "another-worktree" })).rejects.toThrow(
    "default project folder",
  );
  expect(await navigation(f.ctx)).toMatchObject([{ id: "activity" }]);
});

test("setup saves the selected Claude Code model", async () => {
  const f = await fixture();
  const harness = { harnessId: "pstdio.harness-claude-code.harness.claude-code", model: "sonnet" };
  expect((await createAgent(f.ctx, { ...input, harness })).harness).toEqual(harness);
});
