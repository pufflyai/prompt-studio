import { expect, test } from "bun:test";
import { requireEnabledAgent, setAgentEnabled, showAgentState, withEnabledAgent } from "./agent-state";
import { loadAgent } from "./profiles";
import { routineFixture } from "./routine.test-fixture";
import { refreshRun, wakeAgent } from "./runs";
import { saveRecords } from "./storage";

test("legacy agents default On and Off preserves configuration, documents and accepted receipt recovery", async () => {
  const f = await routineFixture();
  const legacy = { ...f.agent } as Partial<typeof f.agent>;
  delete legacy.enabled;
  await saveRecords(f.ctx.storage, [{ target: (await loadAgent(f.ctx.storage, f.agent.id)).record, replace: legacy }]);
  expect((await requireEnabledAgent(f.ctx, f.agent.id)).agent.enabled).toBe(true);
  const request = { agentId: f.agent.id, key: "accepted", prompt: "Check" };
  const run = await wakeAgent(f.ctx, request);
  const state = await showAgentState(f.ctx, f.agent.id);
  const off = await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  expect(off.enabled).toBe(false);
  const { agent } = await loadAgent(f.ctx.storage, f.agent.id);
  expect(agent.configRevision).toBe(f.agent.configRevision);
  expect(agent.identityRevision).toBe(f.agent.identityRevision);
  expect(agent.memoryRevision).toBe(f.agent.memoryRevision);
  expect((await wakeAgent(f.ctx, request)).requestId).toBe(run.requestId);
  expect((await refreshRun(f.ctx, run.id)).requestId).toBe(run.requestId);
  await expect(wakeAgent(f.ctx, { ...request, key: "new" })).rejects.toThrow("agent_off");
  await expect(setAgentEnabled(f.ctx, f.agent.id, true, state.revision)).rejects.toThrow("revision");
  await setAgentEnabled(f.ctx, f.agent.id, true, off.revision);
  expect((await requireEnabledAgent(f.ctx, f.agent.id)).agent.enabled).toBe(true);
});

test("fresh admission callback receives the exact conditional record and never runs while Off", async () => {
  const f = await routineFixture();
  const saved = await loadAgent(f.ctx.storage, f.agent.id);
  expect(await withEnabledAgent(f.ctx, f.agent.id, async ({ record }) => record.at)).toBe(saved.record.at);
  await setAgentEnabled(f.ctx, f.agent.id, false, saved.record.at);
  let called = false;
  await expect(
    withEnabledAgent(f.ctx, f.agent.id, async () => {
      called = true;
    }),
  ).rejects.toThrow("agent_off");
  expect(called).toBe(false);
});

test("saving a routine leaves an unchanged Supervisor toggle valid", async () => {
  const { ctx, agent } = await routineFixture();
  const state = await showAgentState(ctx, agent.id);
  await ctx.storage.records.commit({
    operationId: "unrelated",
    edits: [{ id: "routine:other", kind: "routines", replace: { agentId: agent.id } }],
  });
  expect((await setAgentEnabled(ctx, agent.id, false, state.revision)).enabled).toBe(false);
  await expect(setAgentEnabled(ctx, agent.id, true, state.revision)).rejects.toThrow("saved revision changed");
});
