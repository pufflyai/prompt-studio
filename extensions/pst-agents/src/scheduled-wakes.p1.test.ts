import { expect, test } from "bun:test";
import type { AutomationRun, CommandContext } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { activityList, activitySubmit } from "./agent-ui";
import {
  agentIndex,
  channelApprovalIndex,
  externalWorkspaceIndex,
  identityIndex,
  memoryIndex,
  runIndex,
  scheduledWakeIndex,
} from "./indexes";
import { learningIndex } from "./learning-storage";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { configureAgent, createAgent, loadAgent, profileGeneration } from "./profiles";
import { deleteAgent } from "./retention";
import { routineFixture } from "./routine.test-fixture";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { cancelScheduledWake, dispatchScheduledWake, listScheduledWakes, scheduleWake } from "./scheduled-wakes";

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
    { ...input, at: new Date(input.at).toISOString() },
  );
}

async function queueWake(ctx: CommandContext, input: Parameters<typeof scheduleWake.run>[1]) {
  ctx.automation.enqueue = async () => ({ id: "job", status: "queued" }) as AutomationRun;
  return scheduleWake.run(ctx, input);
}

test("Supervisor schedules a durable wake without starting a session", async () => {
  const f = await routineFixture();
  const at = new Date(Date.now() + 60_000).toISOString();
  const enqueued: Parameters<typeof f.ctx.automation.enqueue>[0][] = [];
  f.ctx.automation.enqueue = async (input) => {
    enqueued.push(input);
    return { id: "job", status: "queued", notBefore: input.notBefore } as AutomationRun;
  };
  f.ctx.automation.get = async () => ({ id: "job", status: "queued", notBefore: at }) as AutomationRun;
  const before = await loadAgent(f.ctx.storage, f.agent.id);
  const input = { agentId: f.agent.id, key: "next-decision", at, prompt: "Ask about the next open decision." };
  expect(await scheduleWake.run(f.ctx, { key: input.key, at, prompt: input.prompt })).toMatchObject({
    id: "job",
    status: "queued",
    notBefore: at,
  });
  await scheduleWake.run(f.ctx, input);
  await expect(scheduleWake.run(f.ctx, { ...input, at: new Date().toISOString(), attempt: 2 })).rejects.toThrow(
    "original time and task",
  );
  await expect(scheduleWake.run(f.ctx, { ...input, prompt: "Different decision.", attempt: 2 })).rejects.toThrow(
    "original time and task",
  );
  expect(enqueued).toHaveLength(1);
  expect((await loadAgent(f.ctx.storage, f.agent.id)).record.revision).toBe(before.record.revision);
  expect(enqueued[0]).toMatchObject({
    command: dispatchScheduledWake.ref,
    notBefore: at,
    input: { params: { ...input, profileGeneration: profileGeneration(f.agent) } },
  });
  await expect(dispatch(f.ctx, { ...input, profileGeneration: profileGeneration(f.agent) })).rejects.toThrow("not due");
  await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: f.agent.configRevision,
    name: f.agent.name,
    harness: { ...f.agent.harness, model: "different-model" },
  });
  await scheduleWake.run(f.ctx, input);
  expect(enqueued).toHaveLength(1);
  expect(f.inputs).toHaveLength(0);
});

test("an expired automation attempt requires an explicit retry of the original wake", async () => {
  const f = await routineFixture();
  let attempts = 0;
  f.ctx.automation.enqueue = async () => ({ id: `job-${++attempts}`, status: "queued" }) as AutomationRun;
  f.ctx.automation.get = async () => undefined;
  const input = {
    agentId: f.agent.id,
    key: "next-decision",
    at: "2026-01-01T10:15:00Z",
    prompt: "Follow up.",
  };
  const first = await scheduleWake.run(f.ctx, input);
  await expect(scheduleWake.run(f.ctx, input)).rejects.toThrow("out of the host's recovery window");
  expect(attempts).toBe(1);
  const retry = await scheduleWake.run(f.ctx, { ...input, attempt: 2 });
  expect(retry).toMatchObject({ id: "job-2", wakeId: first.wakeId });
});

test("rejects a request that cannot fit in host automation before reserving its key", async () => {
  const f = await routineFixture();
  const task = { key: "next", at: new Date(Date.now() + 60_000).toISOString(), prompt: "é".repeat(32_767) };
  await expect(scheduleWake.run(f.ctx, task)).rejects.toThrow("64 KiB");
  expect(await queueWake(f.ctx, { ...task, prompt: "Follow up." })).toMatchObject({ status: "queued" });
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
    at: "2026-01-01T10:15:00Z",
    prompt: "Ask about exactly one pending decision.",
  };
  await queueWake(f.ctx, input);
  const workerInput = { ...input, profileGeneration: profileGeneration(f.agent) };
  f.loseResponse();
  const first = await dispatch(f.ctx, workerInput);
  expect(first).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(await dispatch(f.ctx, workerInput, "attempt-2")).toEqual(first);
  expect(f.inputs.map((task) => task.prompt)).toEqual([input.prompt]);
});

test("turning Supervisor off before the scheduled wake prevents the task", async () => {
  const f = await routineFixture();
  const input = {
    agentId: f.agent.id,
    key: "off",
    profileGeneration: profileGeneration(f.agent),
    at: "2026-01-01T10:15:00Z",
    prompt: "Ask about the next decision.",
  };
  const { profileGeneration: _, ...request } = input;
  await queueWake(f.ctx, request);
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  await expect(dispatch(f.ctx, input)).rejects.toThrow("Turn Supervisor On");
  expect(f.inputs).toHaveLength(0);
});

test("an overdue retry can recover a one-time wake on the host", async () => {
  const f = await routineFixture();
  const completed = { id: "wake", status: "succeeded" } as AutomationRun;
  const at = new Date(Date.now() - 1000).toISOString();
  const keys: string[] = [];
  f.ctx.automation.enqueue = async (input) => {
    keys.push(input.key);
    expect(input.notBefore).toBe(at);
    expect(input.input?.params).toMatchObject({ at, key: "next-decision" });
    return completed;
  };
  const input = { agentId: f.agent.id, key: "next-decision", at, prompt: "Follow up." };
  const original = await scheduleWake.run(f.ctx, input);
  expect(original).toMatchObject(completed);
  expect(await scheduleWake.run(f.ctx, { ...input, attempt: 2 })).toEqual(original);
  expect(keys).toEqual([`${original.wakeId}:1`, `${original.wakeId}:2`]);
  expect(f.inputs).toHaveLength(0);
});

test("a wake belonging to a deleted Supervisor cannot start under its replacement", async () => {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([
    agentIndex,
    runIndex,
    routineIndex,
    occurrenceIndex,
    channelApprovalIndex,
    externalWorkspaceIndex,
    identityIndex,
    memoryIndex,
    learningIndex,
    scheduledWakeIndex,
  ]);
  const prior = profileGeneration(f.agent);
  const input = {
    agentId: f.agent.id,
    key: "next-decision",
    at: "2026-01-01T10:15:00Z",
    prompt: "Ask about the next decision.",
  };
  await queueWake(f.ctx, input);
  await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision);
  const replacement = await createAgent(f.ctx, {
    workspaceId: f.agent.workspaceId,
    name: f.agent.name,
    harness: f.agent.harness,
    identity: "New Supervisor instructions.",
  });
  expect(replacement.id).toBe(f.agent.id);
  expect(profileGeneration(replacement)).not.toBe(prior);
  await expect(dispatch(f.ctx, { ...input, profileGeneration: prior })).rejects.toThrow("Scheduled wake not found");
  await expect(scheduleWake.run(f.ctx, input)).rejects.toThrow("deleted wake");
  expect(await scheduleWake.run(f.ctx, { ...input, key: "new-supervisor-decision" })).toMatchObject({
    status: "queued",
  });
  expect(f.inputs).toHaveLength(0);
});

test("Activity shows the scheduled reply as Supervisor's own turn", async () => {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([runIndex, routineIndex]);
  const input = {
    agentId: f.agent.id,
    key: "next-decision",
    at: "2026-01-01T10:15:00Z",
    prompt: "Check the workplan and ask about the next decision.",
  };
  await queueWake(f.ctx, input);
  const run = await dispatch(f.ctx, { ...input, profileGeneration: profileGeneration(f.agent) });
  await expect(cancelScheduledWake.run(f.ctx, { wakeId: run.id })).rejects.toThrow("wake has already started");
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
  await f.ctx.storage.records.defineIndexes([agentIndex, scheduledWakeIndex]);
  const input = {
    agentId: f.agent.id,
    key: "wake",
    at: "2026-01-01T10:15:00Z",
    prompt: "Check the workplan and ask about the next decision.",
  };
  const { wakeId } = await queueWake(f.ctx, input);
  f.ctx.automation.get = async () => ({ id: "job", status: "queued" }) as AutomationRun;
  f.ctx.automation.cancel = async (id) => {
    expect(id).toBe("job");
    return { id, status: "cancelled" } as AutomationRun;
  };
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
    { wakeId, agentId: input.agentId, key: input.key, status: "queued" },
  ]);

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
  const pending = dispatch(f.ctx, { ...input, profileGeneration: profileGeneration(f.agent) });
  await held.promise;
  try {
    expect(await cancelScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "cancelled" });
  } finally {
    release.resolve();
  }
  await expect(pending).rejects.toThrow();
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([{ wakeId, status: "cancelled" }]);
  await expect(scheduleWake.run(f.ctx, { ...input, attempt: 2 })).rejects.toThrow("wake was cancelled");
  await expect(
    dispatch(f.ctx, { ...input, profileGeneration: profileGeneration(f.agent) }, "attempt-2"),
  ).rejects.toThrow("task key was erased");
  expect(f.inputs).toHaveLength(0);

  const manual = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "manual", prompt: "Check progress." });
  expect(manual).toMatchObject({ status: "submitted", requestId: "r1" });
});
