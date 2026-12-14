import { expect, test } from "bun:test";
import type { AutomationRun, CommandContext } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { activityList, activitySubmit } from "./agent-ui";
import { runIndex } from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { configureAgent } from "./profiles";
import { routineFixture } from "./routine.test-fixture";
import { routineIndex } from "./routine-indexes";
import { cancelScheduledWake, dispatchScheduledWake, scheduleWake } from "./scheduled-wakes";

function dispatch(ctx: CommandContext, input: Parameters<typeof dispatchScheduledWake.run>[1], runId = "wake") {
  return dispatchScheduledWake.run(
    {
      ...ctx,
      invocation: {
        ...ctx.invocation,
        authority: {
          version: 1,
          projectId: ctx.projectId,
          deviceId: "device",
          subject: {
            kind: "automation",
            deviceId: "device",
            commandRef: "pstdio.agents.command.wakes.dispatch",
            runId,
          },
        },
      },
    },
    input,
  );
}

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
    input: { params: { ...input, configRevision: f.agent.configRevision } },
  });
  await expect(dispatch(f.ctx, { ...input, configRevision: f.agent.configRevision })).rejects.toThrow("not due");
  const updated = await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: f.agent.configRevision,
    name: f.agent.name,
    harness: { ...f.agent.harness, model: "different-model" },
  });
  await scheduleWake.run(f.ctx, input);
  expect(enqueued[2]?.key).toBe(enqueued[0]?.key);
  expect(enqueued[2]?.input?.params?.configRevision).toBe(updated.configRevision);
  expect(f.inputs).toHaveLength(0);
});

test("choosing a Supervisor is explicit when the project has more than one profile", async () => {
  const f = await routineFixture();
  const other = await seedLegacyAgent(f.ctx, f.agent, { id: "legacy", name: "Legacy", identity: "Keep it short." });
  const task = { key: "next", at: new Date(Date.now() + 60_000).toISOString(), prompt: "Follow up." };
  f.ctx.automation.enqueue = async ({ input }) => {
    expect(input?.params?.agentId).toBe(other.id);
    return { id: "job", status: "queued" } as AutomationRun;
  };
  await expect(scheduleWake.run(f.ctx, task)).rejects.toThrow("Provide --agent-id");
  expect(await scheduleWake.run(f.ctx, { ...task, agentId: other.id })).toMatchObject({ status: "queued" });
});

test("a due wake submits one Supervisor task even when the worker is retried", async () => {
  const f = await routineFixture();
  const input = {
    agentId: f.agent.id,
    key: "next-decision",
    configRevision: f.agent.configRevision,
    at: "2026-01-01T10:15:00Z",
    prompt: "Ask about exactly one pending decision.",
  };
  f.loseResponse();
  const first = await dispatch(f.ctx, input);
  expect(first).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(await dispatch(f.ctx, input)).toEqual(first);
  expect(f.inputs.map((task) => task.prompt)).toEqual([input.prompt]);
});

test("turning Supervisor off before the scheduled wake prevents the task", async () => {
  const f = await routineFixture();
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  await expect(
    dispatch(f.ctx, {
      agentId: f.agent.id,
      key: "off",
      configRevision: f.agent.configRevision,
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("Turn Supervisor On");
  expect(f.inputs).toHaveLength(0);
});

test("a wake scheduled for an earlier configuration cannot start under a different one", async () => {
  const f = await routineFixture();
  const prior = f.agent.configRevision;
  await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: prior,
    workspaceId: f.agent.workspaceId,
    name: f.agent.name,
    harness: { ...f.agent.harness, model: "different-model" },
  });
  await expect(
    scheduleWake.run(f.ctx, {
      agentId: f.agent.id,
      key: "next-decision",
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("wake time has passed");
  await expect(
    dispatch(f.ctx, {
      agentId: f.agent.id,
      key: "next-decision",
      configRevision: prior,
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("Supervisor configuration changed");
  expect(f.inputs).toHaveLength(0);
});

test("Activity shows the scheduled reply as Supervisor's own turn", async () => {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([runIndex, routineIndex]);
  const run = await dispatch(f.ctx, {
    agentId: f.agent.id,
    key: "next-decision",
    configRevision: f.agent.configRevision,
    at: "2026-01-01T10:15:00Z",
    prompt: "Check the workplan and ask about the next decision.",
  });
  f.ctx.automation.get = async () =>
    ({ id: "wake", commandId: "pstdio.agents.command.wakes.dispatch", status: "running" }) as AutomationRun;
  f.ctx.automation.cancel = async () => {
    throw new Error("A started wake must stay available for receipt recovery.");
  };
  await expect(cancelScheduledWake.run(f.ctx, { runId: "wake" })).rejects.toThrow("wake has already started");
  const reply = "**Which release should I prepare?**";
  const receipt = f.receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["reply"];
  f.ctx.sessions.getConversation = async () => ({
    session: (await f.ctx.sessions.get(receipt.sessionId))!,
    messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: reply }] }],
  });
  const activity = await activityList.run(f.ctx, { agentId: f.agent.id });
  expect(activity.items).toMatchObject([
    { actor: { name: f.agent.name }, isAutomated: true, markdown: "", answer: { text: reply } },
  ]);
});

test("cancellation wins the race before a scheduled task reserves Supervisor", async () => {
  const f = await routineFixture();
  const wake = { id: "wake", commandId: "pstdio.agents.command.wakes.dispatch", status: "running" } as AutomationRun;
  const other = { ...wake, id: "other", commandId: "pstdio.agents.command.routines.dispatch" };
  f.ctx.automation.get = async (id) => (id === wake.id ? wake : other);
  const cancelled: string[] = [];
  f.ctx.automation.cancel = async (id) => {
    cancelled.push(id);
    return { ...wake, status: "cancelled" };
  };
  await expect(cancelScheduledWake.run(f.ctx, { runId: other.id })).rejects.toThrow("Scheduled wake not found");

  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const commit = f.ctx.storage.records.commit;
  f.ctx.storage.records.commit = async (group) => {
    if (group.edits.some((edit) => edit.set?.["/activeRunId"])) {
      held.resolve();
      await release.promise;
    }
    return commit(group);
  };
  const pending = dispatch(f.ctx, {
    agentId: f.agent.id,
    key: "wake",
    configRevision: f.agent.configRevision,
    at: "2026-01-01T10:15:00Z",
    prompt: "Check the workplan and ask about the next decision.",
  });
  await held.promise;
  try {
    expect(await cancelScheduledWake.run(f.ctx, { runId: wake.id })).toMatchObject({ status: "cancelled" });
  } finally {
    release.resolve();
  }
  await expect(pending).rejects.toThrow();
  expect(cancelled).toEqual([wake.id]);
  expect(f.inputs).toHaveLength(0);

  const manual = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "manual", prompt: "Check progress." });
  expect(manual).toMatchObject({ status: "submitted", requestId: "r1" });
});
