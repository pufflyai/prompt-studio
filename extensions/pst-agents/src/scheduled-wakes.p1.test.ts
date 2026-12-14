import { expect, test } from "bun:test";
import type { AutomationRun } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { routineFixture } from "./routine.test-fixture";
import { cancelScheduledWake, dispatchScheduledWake, scheduleWake } from "./scheduled-wakes";

test("Supervisor schedules a durable wake without starting a session", async () => {
  const f = await routineFixture();
  const at = new Date(Date.now() + 60_000).toISOString();
  const enqueued: Parameters<typeof f.ctx.automation.enqueue>[0][] = [];
  f.ctx.automation.enqueue = async (input) => {
    enqueued.push(input);
    return { id: "job", status: "queued", notBefore: input.notBefore } as AutomationRun;
  };
  const input = { agentId: f.agent.id, key: "next-decision", at, prompt: "Ask about the next open decision." };
  expect(await scheduleWake.run(f.ctx, { key: input.key, at, prompt: input.prompt })).toMatchObject({
    id: "job",
    status: "queued",
    notBefore: at,
  });
  await scheduleWake.run(f.ctx, input);
  expect(enqueued).toHaveLength(2);
  expect(enqueued[0]).toEqual(enqueued[1]);
  expect(enqueued[0]).toMatchObject({
    command: dispatchScheduledWake.ref,
    notBefore: at,
    input: { params: input },
  });
  await expect(dispatchScheduledWake.run(f.ctx, input)).rejects.toThrow("not due");
  expect(f.inputs).toHaveLength(0);
});

test("a due wake submits one Supervisor task even when the worker is retried", async () => {
  const f = await routineFixture();
  const input = {
    agentId: f.agent.id,
    key: "next-decision",
    at: "2026-01-01T10:15:00Z",
    prompt: "Ask about exactly one pending decision.",
  };
  f.loseResponse();
  const first = await dispatchScheduledWake.run(f.ctx, input);
  expect(first).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(await dispatchScheduledWake.run(f.ctx, input)).toEqual(first);
  expect(f.inputs.map((task) => task.prompt)).toEqual([input.prompt]);
});

test("turning Supervisor off before the scheduled wake prevents the task", async () => {
  const f = await routineFixture();
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  await expect(
    dispatchScheduledWake.run(f.ctx, {
      agentId: f.agent.id,
      key: "off",
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("Turn Supervisor On");
  expect(f.inputs).toHaveLength(0);
});

test("cancel only accepts jobs owned by the scheduled wake command", async () => {
  const f = await routineFixture();
  const wake = { id: "wake", commandId: "pstdio.agents.command.wakes.dispatch", status: "queued" } as AutomationRun;
  const other = { ...wake, id: "other", commandId: "pstdio.agents.command.routines.dispatch" };
  f.ctx.automation.get = async (id) => (id === wake.id ? wake : other);
  const canceled: string[] = [];
  f.ctx.automation.cancel = async (id) => {
    canceled.push(id);
    return { ...wake, status: "cancelled" };
  };
  await expect(cancelScheduledWake.run(f.ctx, { runId: other.id })).rejects.toThrow("Scheduled wake not found");
  expect(await cancelScheduledWake.run(f.ctx, { runId: wake.id })).toMatchObject({ status: "cancelled" });
  expect(canceled).toEqual([wake.id]);
});
