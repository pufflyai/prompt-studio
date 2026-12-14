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
} from "./indexes";
import { learningIndex } from "./learning-storage";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { configureAgent, createAgent, profileGeneration } from "./profiles";
import { deleteAgent } from "./retention";
import { routineFixture } from "./routine.test-fixture";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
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
  expect(enqueued[2]).toEqual(enqueued[0]);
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
    profileGeneration: profileGeneration(f.agent),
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
      profileGeneration: profileGeneration(f.agent),
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("Turn Supervisor On");
  expect(f.inputs).toHaveLength(0);
});

test("an overdue retry can recover a one-time wake on the host", async () => {
  const f = await routineFixture();
  const completed = { id: "wake", status: "succeeded" } as AutomationRun;
  const at = new Date(Date.now() - 1000).toISOString();
  f.ctx.automation.enqueue = async (input) => {
    expect(input.notBefore).toBe(at);
    expect(input.input?.params).toMatchObject({ at, key: "next-decision" });
    return completed;
  };
  expect(
    await scheduleWake.run(f.ctx, { agentId: f.agent.id, key: "next-decision", at, prompt: "Follow up." }),
  ).toEqual(completed);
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
  ]);
  const prior = profileGeneration(f.agent);
  await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision);
  const replacement = await createAgent(f.ctx, {
    workspaceId: f.agent.workspaceId,
    name: f.agent.name,
    harness: f.agent.harness,
    identity: "New Supervisor instructions.",
  });
  expect(replacement.id).toBe(f.agent.id);
  expect(profileGeneration(replacement)).not.toBe(prior);
  await expect(
    dispatch(f.ctx, {
      agentId: replacement.id,
      key: "next-decision",
      profileGeneration: prior,
      at: "2026-01-01T10:15:00Z",
      prompt: "Ask about the next decision.",
    }),
  ).rejects.toThrow("earlier Supervisor profile");
  expect(f.inputs).toHaveLength(0);
});

test("Activity shows the scheduled reply as Supervisor's own turn", async () => {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([runIndex, routineIndex]);
  const run = await dispatch(f.ctx, {
    agentId: f.agent.id,
    key: "next-decision",
    profileGeneration: profileGeneration(f.agent),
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
    profileGeneration: profileGeneration(f.agent),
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
