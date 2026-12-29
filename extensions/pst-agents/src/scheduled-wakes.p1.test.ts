import { expect, setSystemTime, test } from "bun:test";
import type { AutomationRun, CommandContext } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { activityList, activityOpen, activitySubmit } from "./agent-ui";
import { runsReconcile, runsRetry } from "./commands";
import { runsStop } from "./history-commands";
import {
  agentIndex,
  channelApprovalIndex,
  externalWorkspaceIndex,
  identityIndex,
  learningIndex,
  memoryIndex,
  postIndex,
  runIndex,
  scheduledWakeIndex,
} from "./indexes";
import { seedLegacyAgent } from "./legacy-agent.test-fixture";
import { configureAgent, createAgent, loadAgent, profileGeneration } from "./profiles";
import { deleteAgent } from "./retention";
import { plannerActivity, routineFixture } from "./routine.test-fixture";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { readRun, refreshRun, runKind } from "./runs";
import { scheduledWakeCompletionHook } from "./scheduled-wake-replies";
import {
  cancelScheduledWake,
  dispatchScheduledWake,
  listScheduledWakes,
  retryScheduledWake,
  scheduleWake,
} from "./scheduled-wakes";
import { planOpening } from "./supervisor-defaults";

function dispatch(ctx: CommandContext, wakeId: string, jobId = "job-1") {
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
            runId: jobId,
          },
        },
      },
    },
    { wakeId },
  );
}

async function fixture() {
  const f = await routineFixture();
  f.ctx.invocation = {
    ...f.ctx.invocation,
    authority: { version: 1, projectId: f.ctx.projectId, deviceId: "device", subject: null },
  };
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
    postIndex,
    scheduledWakeIndex,
  ]);
  const jobs = new Map<string, AutomationRun>();
  const jobKeys = new Map<string, AutomationRun>();
  const enqueued: Parameters<typeof f.ctx.automation.enqueue>[0][] = [];
  let failedEnqueue = false;
  let lostEnqueue = false;
  f.ctx.automation.enqueue = async (input) => {
    if (failedEnqueue) {
      failedEnqueue = false;
      throw new Error("Automation unavailable");
    }
    const existing = jobKeys.get(input.key);
    if (existing) {
      // The host refuses a key that was already used with a different input.
      const first = enqueued.find(({ key }) => key === input.key);
      if (JSON.stringify(first) !== JSON.stringify(input)) throw new Error("idempotency_conflict");
      return existing;
    }
    enqueued.push(input);
    const job = { id: `job-${enqueued.length}`, status: "queued", notBefore: input.notBefore } as AutomationRun;
    jobs.set(job.id, job);
    jobKeys.set(input.key, job);
    if (lostEnqueue) {
      lostEnqueue = false;
      throw new Error("Automation response lost");
    }
    return job;
  };
  f.ctx.automation.get = async (id) => jobs.get(id);
  f.ctx.automation.list = async (filter) =>
    [...jobs.values()].filter((job) => !filter?.status || filter.status.includes(job.status)).slice(0, filter?.limit);
  f.ctx.automation.cancel = async (id) => {
    const job = jobs.get(id)!;
    job.status = "cancelled";
    return job;
  };
  const task = { key: "next-decision", at: "2026-01-01T10:15:00Z", prompt: "Ask about the next open decision." };
  return {
    ...f,
    task,
    jobs,
    enqueued,
    failEnqueue: () => {
      failedEnqueue = true;
    },
    loseEnqueue: () => {
      lostEnqueue = true;
    },
  };
}

test("scheduling a wake preserves the original time, task and profile without starting a session", async () => {
  const f = await fixture();
  const before = await loadAgent(f.ctx.storage, f.agent.id);
  const at = new Date(Date.now() + 60_000).toISOString();
  const input = { ...f.task, at };
  const wake = await scheduleFixtureWake(f.ctx, input);
  expect(wake).toMatchObject({ id: "job-1", status: "queued", notBefore: at });
  expect(await scheduleWake.run(f.ctx, input)).toEqual(wake);
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("original time and task");
  await expect(scheduleWake.run(f.ctx, { ...input, prompt: "Different decision." })).rejects.toThrow(
    "original time and task",
  );
  expect(enqueuedWakeParams(f.enqueued)).toEqual([{ wakeId: wake.wakeId }]);
  expect((await loadAgent(f.ctx.storage, f.agent.id)).record.revision).toBe(before.record.revision);
  await expect(dispatch(f.ctx, wake.wakeId)).rejects.toThrow("not due");
  await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: f.agent.configRevision,
    name: f.agent.name,
    harness: { ...f.agent.harness, model: "different-model" },
  });
  expect(await scheduleWake.run(f.ctx, input)).toEqual(wake);
  expect(f.inputs).toHaveLength(0);
});

async function scheduleFixtureWake(ctx: CommandContext, input: Parameters<typeof scheduleWake.run>[1]) {
  const wake = await scheduleWake.run(ctx, input);
  if (!("id" in wake)) throw new Error("Expected a host automation job.");
  return wake;
}

function enqueuedWakeParams(enqueued: Awaited<ReturnType<typeof fixture>>["enqueued"]) {
  return enqueued.map(({ input }) => input?.params);
}

test("an older host without invocation authority refuses to save a wake", async () => {
  const f = await fixture();
  f.ctx.invocation = {};
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Update Prompt Studio");
  expect((await listScheduledWakes.run(f.ctx, {})).items).toEqual([]);
  expect(f.enqueued).toHaveLength(0);
});

test("scheduled wakes can submit with the original singular host precondition", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    if (input.preconditions) throw new Error("Unrecognized key: preconditions");
    expect(input.precondition).toBeDefined();
    return submit(input);
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "submitted", requestId: "r1" });
});

test("choosing a Supervisor is explicit when the project has more than one profile", async () => {
  const f = await fixture();
  const other = await seedLegacyAgent(f.ctx, f.agent, { id: "legacy", name: "Legacy", identity: "Keep it short." });
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Provide --agent-id");
  const wake = await scheduleFixtureWake(f.ctx, { ...f.task, agentId: other.id });
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([{ wakeId: wake.wakeId, agentId: other.id }]);
});

test("the assigned device can manage scheduled wakes during an account outage", async () => {
  const f = await fixture();
  f.ctx.account.projectSyncStatus = async () => {
    throw new Error("account unavailable");
  };
  const wake = await scheduleFixtureWake(f.ctx, f.task);
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([{ wakeId: wake.wakeId }]);
  await cancelScheduledWake.run(f.ctx, { wakeId: wake.wakeId });
  expect(await dispatch(f.ctx, wake.wakeId)).toMatchObject({ status: "cancelled" });
  expect(f.inputs).toHaveLength(0);
});

test("only the assigned device can list or cancel a Supervisor wake", async () => {
  const f = await fixture();
  const other = await seedLegacyAgent(f.ctx, f.agent, {
    id: "legacy",
    name: "Legacy",
    identity: "Keep it short.",
    deviceId: "other-device",
  });
  const own = await scheduleFixtureWake(f.ctx, { ...f.task, agentId: f.agent.id });
  const getDevice = f.ctx.workspaces.getDevice;
  f.ctx.workspaces.getDevice = async () => ({ ...(await getDevice()), deviceId: "other-device" });
  const remote = await scheduleFixtureWake(f.ctx, { ...f.task, agentId: other.id });
  f.ctx.workspaces.getDevice = getDevice;
  expect((await listScheduledWakes.run(f.ctx, {})).items.map(({ wakeId }) => wakeId)).toEqual([own.wakeId]);
  await expect(cancelScheduledWake.run(f.ctx, { wakeId: remote.wakeId })).rejects.toThrow(
    "Use the device that runs Supervisor.",
  );
  expect(f.jobs.get(remote.id)?.status).toBe("queued");
});

test("a due wake submits one Supervisor task even when dispatch is retried", async () => {
  const f = await fixture();
  const prompt = "é".repeat(32_767);
  const wake = await scheduleFixtureWake(f.ctx, { ...f.task, prompt });
  expect(enqueuedWakeParams(f.enqueued)).toEqual([{ wakeId: wake.wakeId }]);
  f.loseResponse();
  const first = await dispatch(f.ctx, wake.wakeId);
  expect(first).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(await dispatch(f.ctx, wake.wakeId, "another-job")).toEqual(first);
  expect(f.inputs.map((task) => task.prompt)).toEqual([prompt].map((text) => planOpening + text));
});

test("an edit during wake reservation prevents submission with stale settings", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const stage = f.ctx.storage.assets.stage;
  f.ctx.storage.assets.stage = async (input) => {
    f.ctx.storage.assets.stage = stage;
    await configureAgent(f.ctx, {
      agentId: f.agent.id,
      expectedRevision: f.agent.configRevision,
      name: f.agent.name,
      harness: { ...f.agent.harness, model: "updated-model" },
    });
    return stage(input);
  };
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("revision changed");
  expect(f.inputs).toHaveLength(0);
  expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "submitted" });
  expect(f.inputs[0]?.target).toMatchObject({ harness: { model: "updated-model" } });
});

test("turning Supervisor off before the scheduled wake prevents the task", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("Turn Supervisor On");
  expect(f.inputs).toHaveLength(0);
});

test("an interrupted scheduling request can recover its saved task by wake ID", async () => {
  const f = await fixture();
  f.failEnqueue();
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Automation unavailable");
  const { items } = await listScheduledWakes.run(f.ctx, {});
  const wakeId = items[0]!.wakeId;
  expect(items).toMatchObject([{ key: f.task.key, status: "unconfirmed" }]);
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ wakeId, status: "queued" });
  await dispatch(f.ctx, wakeId);
  expect(f.inputs.map(({ prompt }) => prompt)).toEqual([f.task.prompt].map((text) => planOpening + text));
});

test("listing keeps other wake IDs when a host job lookup fails", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  const get = f.ctx.automation.get;
  f.ctx.automation.get = async (id) => {
    if (id === first.id) throw new Error("Automation lookup unavailable");
    return get(id);
  };
  f.loseEnqueue();
  const next = { ...f.task, key: "another-topic" };
  await expect(scheduleWake.run(f.ctx, next)).rejects.toThrow("Automation response lost");
  const { items } = await listScheduledWakes.run(f.ctx, {});
  expect(items.find(({ wakeId }) => wakeId === first.wakeId)).toMatchObject({
    status: "unconfirmed",
    error: { message: "Automation lookup unavailable" },
  });
  const second = items.find(({ key }) => key === next.key);
  expect(second?.status).toBe("unconfirmed");
  expect(typeof second?.wakeId).toBe("string");
  expect(await retryScheduledWake.run(f.ctx, { wakeId: second!.wakeId })).toMatchObject({ status: "queued" });
});

test("listing a completed wake preserves the continuation cursor", async () => {
  const f = await fixture();
  for (let index = 0; index < 25; index++) {
    await scheduleWake.run(f.ctx, { ...f.task, key: `topic-${index}` });
  }
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await dispatch(f.ctx, wakeId);
  const run = await readRun(f.ctx.storage, wakeId);
  f.receipts.get(run.admissionKey!)!.status = "completed";
  const first = await listScheduledWakes.run(f.ctx, {});
  expect(first.items).toHaveLength(25);
  expect(first.nextCursor).toBeTruthy();
  const rest = await listScheduledWakes.run(f.ctx, { cursor: first.nextCursor ?? undefined });
  expect(rest.items).toHaveLength(1);
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ requestStatus: "running" });
});

test("retry reuses an unconfirmed host job that is still queued after 30 days", async () => {
  const f = await fixture();
  setSystemTime(new Date("2026-01-01T10:00:00Z"));
  try {
    f.loseEnqueue();
    await expect(scheduleWake.run(f.ctx, { ...f.task, at: "2026-03-02T10:00:00Z" })).rejects.toThrow(
      "Automation response lost",
    );
    const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
    setSystemTime(new Date("2026-02-01T10:00:00Z"));
    expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ id: "job-1", status: "queued" });
    await cancelScheduledWake.run(f.ctx, { wakeId });
    expect(f.jobs.get("job-1")?.status).toBe("cancelled");
    expect(f.enqueued).toHaveLength(1);
  } finally {
    setSystemTime();
  }
});

test("retry re-arms a known queued host job without creating a second job", async () => {
  const f = await fixture();
  const wake = await scheduleFixtureWake(f.ctx, f.task);
  const enqueue = f.ctx.automation.enqueue;
  const keys: string[] = [];
  f.ctx.automation.enqueue = async (input) => {
    keys.push(input.key);
    return enqueue(input);
  };
  expect(await retryScheduledWake.run(f.ctx, { wakeId: wake.wakeId })).toMatchObject({
    id: wake.id,
    status: "queued",
  });
  expect(keys).toEqual([`${wake.wakeId}:1`]);
  expect(f.enqueued).toHaveLength(1);
});

test("a failed retry keeps the previous automation visible and a later retry recovers", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  f.jobs.get(first.id)!.status = "failed";
  f.loseEnqueue();
  await expect(retryScheduledWake.run(f.ctx, { wakeId: first.wakeId })).rejects.toThrow("Automation response lost");
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
    { wakeId: first.wakeId, status: "unconfirmed", attempt: 2, previousAttempt: { attempt: 1, status: "failed" } },
  ]);
  expect(await retryScheduledWake.run(f.ctx, { wakeId: first.wakeId })).toMatchObject({ id: "job-2" });
  expect(f.enqueued.map(({ key }) => key)).toEqual([`${first.wakeId}:1`, `${first.wakeId}:2`]);
});

test("retry recovers an unseen failed automation and schedules one new attempt", async () => {
  const f = await fixture();
  f.loseEnqueue();
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Automation response lost");
  f.jobs.get("job-1")!.status = "failed";
  const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ id: "job-2", wakeId });
  expect(f.enqueued.map(({ key }) => key)).toEqual([`${wakeId}:1`, `${wakeId}:2`]);
  expect(await dispatch(f.ctx, wakeId, "job-2")).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(f.inputs).toHaveLength(1);
});

test("a confirmed admission refusal needs a new key instead of another dispatch attempt", async () => {
  const f = await fixture();
  f.ctx.sessions.submissions.submit = async () => {
    const error = new Error("Enable the configured harness.");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const activityUpdates: string[] = [];
  f.ctx.events.emit = async () => {
    activityUpdates.push((await readRun(f.ctx.storage, wakeId)).status);
    return { delivered: 1 };
  };
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("Enable the configured harness");
  expect(activityUpdates).toEqual(["uncertain", "refused"]);
  const opened: string[] = [];
  f.ctx.navigation.open = (target) => {
    if (target.kind === "dialog" && target.resource) opened.push(target.resource.id);
  };
  await activityOpen.run(f.ctx, { itemId: wakeId, agentId: f.agent.id });
  expect(opened).toEqual([wakeId]);
  const editor = extension.views.find(({ id }) => id === "run-reconciliation")?.body;
  if (editor?.kind !== "controls") throw new Error("Task reconciliation view is missing");
  const review = await editor.query(f.ctx, {
    renderer: { rendererId: "run-reconciliation", resource: { type: runKind, id: wakeId } },
  });
  expect(review).toHaveProperty("readOnly", true);
  expect(review.params?.find(({ id }) => id === "saved-task")).toMatchObject({ value: f.task.prompt });
  f.jobs.delete("job-1");
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
    { wakeId, status: "refused", error: "Enable the configured harness." },
  ]);
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("Schedule a new wake with a new key");
  expect(f.enqueued).toHaveLength(1);
  const signedOut = f.ctx.account.status;
  f.ctx.account.status = async () => ({ ...(await signedOut()), login: alternateLogin });
  f.ctx.sessions.submissions.submit = async (input) => ({
    key: input.key,
    projectId: f.ctx.projectId,
    deviceId: "device",
    sessionId: "another-session",
    requestId: "another-request",
    status: "running",
    assistantMessageIds: [],
  });
  expect(
    await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "other-work", prompt: "Check progress." }),
  ).toMatchObject({
    status: "submitted",
  });
});

for (const command of ["schedule", "list", "retry"] as const) {
  test(`${command} reports an expired session even when the wake has an earlier request ID`, async () => {
    const f = await fixture();
    const { wakeId } = await scheduleWake.run(f.ctx, f.task);
    await dispatch(f.ctx, wakeId);
    f.ctx.sessions.submissions.get = async () => {
      throw new Error("expired_submission_key");
    };
    if (command === "schedule") {
      expect(await scheduleWake.run(f.ctx, f.task)).toMatchObject({
        wakeId,
        status: "refused",
        error: "The session was deleted. Start a new conversation.",
      });
    } else if (command === "list") {
      expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
        { wakeId, status: "refused", error: "The session was deleted. Start a new conversation." },
      ]);
    } else {
      await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("The session was deleted");
      expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
        { id: wakeId, status: "refused", needsResolution: true },
      ]);
    }
    expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({
      status: command === "retry" ? "refused" : "submitted",
      requestId: "r1",
    });
    expect(f.inputs).toHaveLength(1);
  });
}

test("retry reports a storage error after definitive session expiration", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await dispatch(f.ctx, wakeId);
  f.ctx.sessions.submissions.get = async () => {
    throw new Error("expired_submission_key");
  };
  f.ctx.storage.records.commit = async () => {
    throw new Error("Wake storage unavailable");
  };
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("Wake storage unavailable");
});

test("retry saves an accepted host receipt that the interrupted dispatch could not record", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const get = f.ctx.sessions.submissions.get;
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.get = async () => null;
  let submits = 0;
  f.ctx.sessions.submissions.submit = async (input) => {
    if (++submits > 1) throw new Error("Submission transport unavailable");
    return submit(input);
  };
  f.loseResponse();
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  expect((await readRun(f.ctx.storage, wakeId)).status).toBe("uncertain");
  await expect(
    activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "blocked", prompt: "Check progress." }),
  ).rejects.toThrow("could not confirm this wake");
  f.jobs.get("job-1")!.status = "failed";
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
    { wakeId, status: "unconfirmed", error: expect.stringContaining("could not confirm") },
  ]);
  f.ctx.sessions.submissions.get = async () => {
    throw new Error("Session receipt unavailable");
  };
  const opened: string[] = [];
  f.ctx.navigation.open = (target) => {
    if (target.kind === "dialog" && target.resource) opened.push(target.resource.id);
  };
  await activityOpen.run(f.ctx, { itemId: wakeId, agentId: f.agent.id });
  expect(opened).toEqual([wakeId]);
  const editor = extension.views.find(({ id }) => id === "run-reconciliation")?.body;
  if (editor?.kind !== "controls") throw new Error("Task reconciliation view is missing");
  const review = await editor.query(f.ctx, {
    renderer: { rendererId: "run-reconciliation", resource: { type: runKind, id: wakeId } },
  });
  expect(review.params?.find(({ id }) => id === "saved-task")).toMatchObject({
    type: "readOnly",
    value: f.task.prompt,
  });

  f.ctx.sessions.submissions.get = get;
  await expect(runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).rejects.toThrow(
    "A session was accepted",
  );
  const refreshes: string[] = [];
  f.ctx.events.emit = async () => {
    refreshes.push((await readRun(f.ctx.storage, wakeId)).status);
    return { delivered: 1 };
  };
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "succeeded", requestId: "r1" });
  expect(refreshes).toEqual(["submitted"]);
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(f.inputs).toHaveLength(1);
});

const alternateLogin = {
  accountId: "another-account",
  managerOrigin: "https://account.example",
  relayOrigin: "",
  deviceId: "device",
};

test("an uncertain scheduled submission cannot start again under a different account", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const get = f.ctx.sessions.submissions.get;
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.get = async () => null;
  let submits = 0;
  f.ctx.sessions.submissions.submit = async (input) => {
    if (++submits > 1) throw new Error("Submission transport unavailable");
    return submit(input);
  };
  f.loseResponse();
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const signedOut = f.ctx.account.status;
  f.ctx.account.status = async () => ({
    ...(await signedOut()),
    login: alternateLogin,
  });
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("A second session must not start");
  };
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("original account");
  f.ctx.account.status = signedOut;
  f.ctx.sessions.submissions.get = get;
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "succeeded", requestId: "r1" });
  expect(f.inputs).toHaveLength(1);
});

test("an account change inside the host call cannot cause a second scheduled session", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const signedOut = f.ctx.account.status;
  const submit = f.ctx.sessions.submissions.submit;
  const alternateAccount = async () => ({ ...(await signedOut()), login: alternateLogin });
  const sessionReceipts = new Map<string, Awaited<ReturnType<typeof submit>>>();
  let submissions = 0;
  let receiptAvailable = false;
  f.ctx.sessions.submissions.get = async ({ key }) => {
    if (!receiptAvailable || !(await f.ctx.account.status()).login) return null;
    return sessionReceipts.get(key) ?? null;
  };
  f.ctx.sessions.submissions.submit = async (input) => {
    if (++submissions === 1) {
      f.ctx.account.status = alternateAccount;
      sessionReceipts.set(input.key, await submit(input));
      throw new Error("Submission response lost");
    }
    return submit({ ...input, key: `another-account:${input.key}` });
  };
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow();
  f.ctx.account.status = signedOut;
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("could not confirm");
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  receiptAvailable = true;
  f.ctx.account.status = alternateAccount;
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "succeeded", requestId: "r1" });
  expect(submissions).toBe(1);
  expect(f.inputs).toHaveLength(1);
});

test("an exact running receipt keeps Supervisor busy while session output finishes", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await dispatch(f.ctx, wakeId);
  f.ctx.sessions.get = async () => ({ status: "completed" }) as never;
  const next = await scheduleWake.run(f.ctx, { ...f.task, key: "other-work", prompt: "Check progress." });
  expect(await dispatch(f.ctx, next.wakeId, "job-2")).toMatchObject({ status: "deferred", attempt: 2 });
  expect(f.inputs).toHaveLength(1);
  // A person's message starts beside the scheduled wake.
  const manual = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "ask", prompt: "Check progress." });
  expect(manual.requestId).toBeDefined();
  expect(f.inputs).toHaveLength(2);
});

test("a wake that comes due while Supervisor is busy runs once Supervisor is free", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, first.wakeId, first.id);
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "follow-up", prompt: "Send the screenshots." });
  const before = Date.now();
  const deferred = await dispatch(f.ctx, next.wakeId, next.id);
  expect(deferred).toMatchObject({ wakeId: next.wakeId, status: "deferred", attempt: 2, jobId: "job-3" });
  expect(f.enqueued.at(-1)).toMatchObject({ key: `${next.wakeId}:2`, input: { params: { wakeId: next.wakeId } } });
  expect(Date.parse(f.enqueued.at(-1)!.notBefore!) - before).toBeGreaterThanOrEqual(5 * 60_000);
  expect((await listScheduledWakes.run(f.ctx, {})).items).toContainEqual(
    expect.objectContaining({ wakeId: next.wakeId, status: "queued", attempt: 2 }),
  );
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).upcoming).toContainEqual({
    id: next.wakeId,
    kind: "wake",
    title: "Send the screenshots.",
    dueAt: f.enqueued.at(-1)!.notBefore!,
  });
  // A repeated delivery of the older job reports the waiting retry instead of scheduling another.
  expect(await dispatch(f.ctx, next.wakeId, next.id)).toMatchObject({ status: "deferred", attempt: 2, jobId: "job-3" });
  expect(f.enqueued).toHaveLength(3);
  f.jobs.get("job-3")!.status = "cancelled";
  await expect(dispatch(f.ctx, next.wakeId, next.id)).rejects.toThrow("active request");
  f.jobs.get("job-3")!.status = "queued";
  expect(f.inputs).toHaveLength(1);

  f.receipts.get(f.inputs[0]!.key)!.status = "completed";
  expect(await dispatch(f.ctx, next.wakeId, "job-3")).toMatchObject({ status: "submitted", requestId: "r2" });
  // Supervisor adds its standing instructions before each task.
  expect(f.inputs.map(({ prompt }) => prompt.split("\n\n").at(-1))).toEqual([f.task.prompt, "Send the screenshots."]);
});

test("a deferred attempt keeps its start time when retry or cancellation recovers it", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, first.wakeId, first.id);
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." });
  // The host accepts the deferred job but its response is lost.
  f.loseEnqueue();
  await expect(dispatch(f.ctx, next.wakeId, next.id)).rejects.toThrow("Automation response lost");
  const deferred = f.enqueued.at(-1)!;
  expect(deferred.key).toBe(`${next.wakeId}:2`);
  expect(deferred.notBefore).not.toBe(new Date(f.task.at).toISOString());
  expect(await retryScheduledWake.run(f.ctx, { wakeId: next.wakeId })).toMatchObject({ id: "job-3" });
  expect(await scheduleWake.run(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." })).toMatchObject({
    id: "job-3",
  });
  expect(await cancelScheduledWake.run(f.ctx, { wakeId: next.wakeId })).toMatchObject({ status: "cancelled" });
  expect(f.jobs.get("job-3")?.status).toBe("cancelled");
  expect(f.enqueued).toHaveLength(3);
});

test("a deferred attempt whose job ID was lost still schedules the next retry when it runs", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, first.wakeId, first.id);
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." });
  f.loseEnqueue();
  await expect(dispatch(f.ctx, next.wakeId, next.id)).rejects.toThrow("Automation response lost");
  // The host runs the accepted attempt while Supervisor is still busy, without a manual retry.
  expect(await dispatch(f.ctx, next.wakeId, "job-3")).toMatchObject({ status: "deferred", attempt: 3, jobId: "job-4" });
  expect(f.enqueued.map(({ key }) => key).slice(-2)).toEqual([`${next.wakeId}:2`, `${next.wakeId}:3`]);
  f.receipts.get(f.inputs[0]!.key)!.status = "completed";
  expect(await dispatch(f.ctx, next.wakeId, "job-4")).toMatchObject({ status: "submitted" });
  // Supervisor adds its standing instructions before each task.
  expect(f.inputs.map(({ prompt }) => prompt.split("\n\n").at(-1))).toEqual([f.task.prompt, "Check again."]);
});

test("a first attempt whose job ID was lost can still defer while Supervisor is busy", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, first.wakeId, first.id);
  f.loseEnqueue();
  await expect(scheduleWake.run(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." })).rejects.toThrow(
    "Automation response lost",
  );
  const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items.find(({ key }) => key === "follow-up")!;
  expect(await dispatch(f.ctx, wakeId, "job-2")).toMatchObject({ status: "deferred", attempt: 2, jobId: "job-3" });
});

test("a wake behind an unconfirmed admission waits for a person instead of retrying", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Transport stopped before the host received the request");
  };
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await expect(dispatch(f.ctx, first.wakeId, first.id)).rejects.toThrow("could not confirm");
  f.ctx.sessions.submissions.submit = submit;
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." });
  // Another worker may still be submitting during the grace period, so the wake waits.
  expect(await dispatch(f.ctx, next.wakeId, next.id)).toMatchObject({ status: "deferred", jobId: "job-3" });
  setSystemTime(new Date(Date.now() + 31_000));
  try {
    await expect(dispatch(f.ctx, next.wakeId, "job-3")).rejects.toThrow("resolve the uncertain run");
  } finally {
    setSystemTime();
  }
  expect(f.enqueued).toHaveLength(3);
  expect(f.inputs).toHaveLength(0);
});

test("a wake stops waiting for a busy Supervisor after two hours of retries", async () => {
  const f = await fixture();
  const first = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, first.wakeId, first.id);
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "follow-up", prompt: "Check again." });
  let jobId = next.id;
  for (let attempt = 2; attempt <= 24; attempt++) {
    const deferred = await dispatch(f.ctx, next.wakeId, jobId);
    expect(deferred).toMatchObject({ status: "deferred", attempt });
    jobId = (deferred as { jobId: string }).jobId;
  }
  await expect(dispatch(f.ctx, next.wakeId, jobId)).rejects.toThrow("active request");
  expect(f.inputs).toHaveLength(1);
});

for (const status of ["completed", "disconnected"] as const) {
  test(`${status} sessions accepted during an account switch release Supervisor`, async () => {
    const f = await fixture();
    const signedOut = f.ctx.account.status;
    const submit = f.ctx.sessions.submissions.submit;
    f.ctx.sessions.submissions.submit = async (input) => {
      f.ctx.account.status = async () => ({ ...(await signedOut()), login: alternateLogin });
      return submit(input);
    };
    const { wakeId } = await scheduleWake.run(f.ctx, f.task);
    expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "submitted", requestId: "r1" });
    f.ctx.account.status = signedOut;
    const prior = await readRun(f.ctx.storage, wakeId);
    const getReceipt = f.ctx.sessions.submissions.get;
    f.ctx.sessions.submissions.get = async ({ key }) => {
      if (key !== prior.admissionKey) return getReceipt({ key });
      if (status === "disconnected") throw new Error("Receipt lookup unavailable");
      return null;
    };
    f.ctx.sessions.submissions.submit = submit;
    f.ctx.sessions.get = async () => ({ status }) as never;
    expect(
      await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "other-work", prompt: "Check progress." }),
    ).toMatchObject({
      status: "submitted",
    });
    expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({
      requestStatus: "running",
      requestId: "r1",
    });
    expect(f.inputs).toHaveLength(2);
  });
}

test("stopping a scheduled run redirects to the current session without cancelling a follow-up", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await dispatch(f.ctx, wakeId);
  f.ctx.sessions.get = async () => ({ status: "in_progress" }) as never;
  const stopped: string[] = [];
  f.ctx.sessions.stop = async (id) => {
    stopped.push(id);
  };
  await expect(runsStop.run(f.ctx, { runId: wakeId })).rejects.toThrow("Open the wake's session");
  expect(stopped).toEqual([]);
});

test("retrying a saved wake through Activity publishes the final refusal", async () => {
  const f = await fixture();
  f.ctx.workspaces.create = async () => {
    throw new Error("Workspace transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("no confirmed request");
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  const activityUpdates: string[] = [];
  f.ctx.events.emit = async () => {
    activityUpdates.push((await readRun(f.ctx.storage, wakeId)).status);
    return { delivered: 1 };
  };
  const editor = extension.views.find(({ id }) => id === "run-reconciliation")?.body;
  if (editor?.kind !== "controls" || !editor.onApply) throw new Error("Task reconciliation view is missing");
  f.ctx.commands.execute = async (command, input) => {
    if (command.id !== runsRetry.id) throw new Error("Unexpected command");
    return { ok: true, status: "success", value: (await runsRetry.run(f.ctx, input.params as never)) as never };
  };
  await expect(
    editor.onApply(f.ctx, {
      renderer: { rendererId: "run-reconciliation", resource: { type: runKind, id: wakeId } },
      values: { decision: "retry" },
    }),
  ).rejects.toThrow("Turn Supervisor On");
  expect(activityUpdates).toEqual(["refused"]);
});

test("a scheduled refusal cannot overwrite another worker's submission claim", async () => {
  const f = await fixture();
  f.ctx.workspaces.create = async () => {
    throw new Error("Workspace transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("no confirmed request");
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  const ownerRun = await readRun(f.ctx.storage, wakeId);
  const storage = f.ctx.storage;
  const commit = storage.records.commit;
  const compare = storage.records.commitIfCurrent;
  const markSubmission = async (group: Parameters<typeof commit>[0]) => {
    const refusal = group.edits.find(
      ({ replace }) => replace && typeof replace === "object" && "status" in replace && replace.status === "refused",
    );
    if (!refusal) return;
    await commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: refusal.recordId, set: { "/submissionStarted": true } }],
    });
    f.receipts.set(ownerRun.admissionKey!, {
      key: ownerRun.admissionKey!,
      projectId: f.ctx.projectId,
      deviceId: "device",
      sessionId: "s1",
      requestId: "r1",
      status: "running",
      assistantMessageIds: [],
    });
  };
  storage.records.commit = async (group) => {
    await markSubmission(group);
    return commit(group);
  };
  storage.records.commitIfCurrent = async (group) => {
    await markSubmission(group);
    return compare(group);
  };
  await runsRetry.run(f.ctx, { runId: wakeId });
  expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "succeeded", requestId: "r1" });
});

test("an unconfirmed submission can be dismissed after the host never received it", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Transport stopped before the host received the request");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ status: "uncertain", submissionStarted: true });
  expect(f.inputs).toHaveLength(0);
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
    { id: wakeId, status: "abandoned", needsResolution: false },
  ]);
  f.ctx.sessions.submissions.submit = submit;
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("Check Sessions for the original task");
  expect(
    await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "other-work", prompt: "Check progress." }),
  ).toMatchObject({
    status: "submitted",
  });
  expect(f.inputs).toHaveLength(1);
});

test("a dismissal committed during submission claim prevents the host call", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const storage = f.ctx.storage;
  const commit = storage.records.commitIfCurrent;
  storage.records.commitIfCurrent = async (group) => {
    const result = await commit(group);
    const claim = group.edits.find(({ set }) => set?.["/submissionStarted"] === true);
    if (claim) {
      // Another process can dismiss the wake while this worker holds its local admission lock.
      const { record: profile } = await loadAgent(storage, f.agent.id);
      const run = await storage.records.read(claim.recordId);
      await commit({
        operationId: crypto.randomUUID(),
        edits: [
          { recordId: profile.recordId, expectedRevision: profile.revision, set: { "/activeRunId": null } },
          { recordId: run.recordId, expectedRevision: run.revision, set: { "/status": "abandoned" } },
        ],
      });
    }
    return result;
  };
  let submissions = 0;
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    submissions++;
    return submit(input);
  };
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("no confirmed request");
  expect(submissions).toBe(0);
  expect(await readRun(storage, wakeId)).toMatchObject({ status: "abandoned" });
});

test("a scheduled run that never reached submission can be dismissed after a sign-in change", async () => {
  const f = await fixture();
  f.ctx.workspaces.create = async () => {
    throw new Error("Workspace transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("no confirmed request");
  const run = await readRun(f.ctx.storage, wakeId);
  expect(run.submissionStarted).toBeUndefined();
  const signedOut = f.ctx.account.status;
  f.ctx.account.status = async () => ({ ...(await signedOut()), login: alternateLogin });
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("original account");
  expect(f.enqueued).toHaveLength(1);
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
  expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({ deleted: true });
  expect(f.inputs).toHaveLength(0);
});

test("an unconfirmed submission can be dismissed after a sign-in change", async () => {
  const f = await fixture();
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Transport stopped");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const signedOut = f.ctx.account.status;
  f.ctx.account.status = async () => ({ ...(await signedOut()), login: alternateLogin });
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
  expect(f.inputs).toHaveLength(0);
});

test("Activity still offers dismissal when it cannot read the saved wake task", async () => {
  const f = await fixture();
  f.ctx.workspaces.create = async () => {
    throw new Error("Workspace transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("no confirmed request");
  f.ctx.storage.assets.read = async () => {
    throw new Error("Missing task asset");
  };
  const editor = extension.views.find(({ id }) => id === "run-reconciliation")?.body;
  if (editor?.kind !== "controls") throw new Error("Task reconciliation view is missing");
  const review = await editor.query(f.ctx, {
    renderer: { rendererId: "run-reconciliation", resource: { type: runKind, id: wakeId } },
  });
  expect(review.params?.find(({ id }) => id === "saved-task")).toMatchObject({
    value: "Prompt Studio could not verify the saved task.",
  });
  expect(review.params?.find(({ id }) => id === "admission")).toMatchObject({
    value: expect.stringContaining("Stop tracking this wake"),
  });
  expect(review.params?.find(({ id }) => id === "decision")).toMatchObject({
    defaultValue: "abandon",
    options: [{ id: "abandon", name: "Stop tracking this wake" }],
  });
});

for (const linked of [true, false]) {
  test(`recovery pins wake snapshots when the workspace has a terminal session, with run link = ${linked}`, async () => {
    const f = await fixture();
    const submit = f.ctx.sessions.submissions.submit;
    f.ctx.sessions.submissions.get = async () => null;
    f.ctx.sessions.submissions.submit = async (input) => {
      await submit(input);
      throw new Error("Submission response lost");
    };
    const { wakeId } = await scheduleWake.run(f.ctx, f.task);
    await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
    const run = await readRun(f.ctx.storage, wakeId);
    f.ctx.sessions.query = async (input) => ({
      items:
        input?.workspaceId === run.contextWorkspaceId && (!input?.anchor || linked) && !input?.status
          ? [{ id: "s1", status: "disconnected", workspaceId: run.contextWorkspaceId } as never]
          : [],
      nextCursor: null,
    });
    expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({
      status: "abandoned",
      sessionId: null,
    });
    expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({
      deleted: false,
      retainedRuns: 1,
    });
    expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ identityRevision: run.identityRevision });
  });
}

test("Activity shows the reply when an exact receipt returns after dismissal", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.get = async () => null;
  f.ctx.sessions.submissions.submit = async (input) => {
    await submit(input);
    throw new Error("Submission response lost");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const run = await readRun(f.ctx.storage, wakeId);
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
  f.ctx.sessions.submissions.get = get;
  const receipt = f.receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["reply"];
  receipt.exitCause = "completed";
  expect(await refreshRun(f.ctx, wakeId)).toMatchObject({ status: "abandoned" });
  const reply = "**Which decision should I bring up next?**";
  f.ctx.sessions.getConversation = async () => ({
    session: (await f.ctx.sessions.get(receipt.sessionId))!,
    messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: reply }] }],
  });
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
    { id: wakeId, status: "completed", answer: { text: reply }, canReply: false },
  ]);
  const opened: string[] = [];
  f.ctx.sessions.get = async () => ({ id: receipt.sessionId, title: "Supervisor", status: "completed" }) as never;
  f.ctx.navigation.open = (target) => {
    if (target.kind === "page" && target.resource) opened.push(target.resource.id);
  };
  await activityOpen.run(f.ctx, { itemId: wakeId, agentId: f.agent.id });
  expect(opened).toEqual([receipt.sessionId]);
  f.ctx.sessions.submissions.get = async () => {
    throw new Error("expired_submission_key");
  };
  f.ctx.sessions.get = async () => null;
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
    { id: wakeId, status: "abandoned", needsResolution: false },
  ]);
});

test.each([true, false])("deletion keeps a moved wake session's snapshots (receipt available: %s)", async (visible) => {
  const f = await fixture();
  const { get, submit } = f.ctx.sessions.submissions;
  f.ctx.sessions.submissions.get = async () => null;
  f.ctx.sessions.submissions.submit = async (input) => {
    await submit(input);
    throw new Error("Submission response lost");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const run = await readRun(f.ctx.storage, wakeId);
  await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" });
  if (visible) f.ctx.sessions.submissions.get = get;
  const session = { id: "s1", workspaceId: "another-workspace", status: "completed" } as never;
  f.ctx.sessions.query = async (input) => ({
    items: !visible && input?.anchor?.type === runKind && input.anchor.id === run.id ? [session] : [],
    nextCursor: null,
  });
  f.ctx.sessions.get = async (id) => (id === "s1" ? session : null);
  expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({
    deleted: false,
    retainedRuns: 1,
  });
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({
    identityRevision: run.identityRevision,
    memoryRevision: run.memoryRevision,
  });
});

test.each([true, false])("a one-time wake retains the opening (final question %s)", async (hasFinal) => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const run = await dispatch(f.ctx, wakeId);
  if (!("admissionKey" in run)) throw new Error("Expected a submitted wake.");
  const receipt = f.receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.exitCause = "completed";
  receipt.assistantMessageIds = ["reply"];
  const progress = "I checked the release workflow.";
  const question = "**Should I prepare a release with the Activity fix?**";
  f.ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "reply", role: "assistant", excerpt: progress, truncated: true }],
    coverage: "complete",
    unavailable: [],
    nextCursor: null,
    scannedBytes: 5000,
  });
  f.ctx.sessions.getConversation = async () => {
    throw new Error("Conversation unavailable");
  };
  const read = async () => (await activityList.run(f.ctx, { agentId: f.agent.id })).items[0];
  expect(await read()).toMatchObject({ answer: null, canOpen: true });
  f.ctx.sessions.getConversation = async () => ({
    session: (await f.ctx.sessions.get(receipt.sessionId))!,
    messages: [
      {
        id: "reply",
        role: "assistant",
        parts: [
          { type: "text", text: progress },
          { type: "tool", tool: "sample" },
          ...(hasFinal ? [{ type: "text" as const, text: question }] : []),
        ],
      },
    ],
  });
  expect(await read()).toMatchObject({
    opening: { text: progress },
    answer: hasFinal ? { text: question, truncated: false } : null,
  });
  await scheduledWakeCompletionHook.run(
    { ...f.ctx, eventId: "completed", deliveryId: "wake-completed" },
    { sessionId: receipt.sessionId, projectId: f.ctx.projectId },
  );
  f.ctx.sessions.getConversation = async () => {
    throw new Error("Conversation unavailable again");
  };
  expect(await read()).toMatchObject({
    opening: { text: progress },
    answer: hasFinal ? { text: question, truncated: false } : null,
  });
});

test.each([true, false])("Activity can review a deleted wake (receipt error: %s)", async (error) => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "submitted", sessionId: "s1" });
  f.ctx.sessions.submissions.get = async () => {
    if (error) throw new Error("Receipt service unavailable");
    return null;
  };
  f.ctx.sessions.get = async () => {
    throw new Error("Session service unavailable");
  };
  const read = async () => (await activityList.run(f.ctx, { agentId: f.agent.id })).items[0];
  expect(await read()).toMatchObject({ status: "receipt-unavailable", needsResolution: false });
  f.ctx.sessions.get = async () => null;
  expect(await read()).toMatchObject({ status: "refused", needsResolution: true, canOpen: true });
  const opened: string[] = [];
  f.ctx.navigation.open = (target) => {
    if (target.kind === "dialog" && target.resource) opened.push(target.resource.id);
  };
  await activityOpen.run(f.ctx, { agentId: f.agent.id, itemId: wakeId });
  expect(opened).toEqual([wakeId]);
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ status: "refused", sessionId: null });
});

test.each(["wake commands", "new task"])("a deleted wake with an unavailable receipt allows %s", async (action) => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "submitted", sessionId: "s1" });
  const getReceipt = f.ctx.sessions.submissions.get;
  const run = await readRun(f.ctx.storage, wakeId);
  f.ctx.sessions.submissions.get = async (input) => {
    if (input.key === run.admissionKey) throw new Error("Receipt service unavailable");
    return getReceipt(input);
  };
  const getSession = f.ctx.sessions.get;
  f.ctx.sessions.get = async (id) => (id === "s1" ? null : getSession(id));
  if (action === "wake commands") {
    expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([{ wakeId, status: "refused" }]);
    await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("The session was deleted");
  } else {
    expect(
      await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "next-task", prompt: "Check progress." }),
    ).toMatchObject({ status: "submitted", sessionId: "s2" });
  }
  expect(await readRun(f.ctx.storage, wakeId)).toMatchObject({ status: "refused", sessionId: null });
});

test("several terminal sessions cannot prevent dismissal of an unconfirmed wake", async () => {
  const f = await fixture();
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Submission transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const run = await readRun(f.ctx.storage, wakeId);
  f.ctx.sessions.query = async (input) => {
    if (input?.workspaceId !== run.contextWorkspaceId || input?.anchor || input?.status)
      return { items: [], nextCursor: null };
    return {
      items: ["s1", "s2"].map((id) => ({ id, workspaceId: run.contextWorkspaceId, status: "completed" }) as never),
      nextCursor: "more-terminal-sessions",
    };
  };
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
});

test("deleting the wake workspace still allows dismissing an unconfirmed submission", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Submission transport unavailable");
  };
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await expect(dispatch(f.ctx, wakeId)).rejects.toThrow("could not confirm");
  const run = await readRun(f.ctx.storage, wakeId);
  const getWorkspace = f.ctx.workspaces.get;
  f.ctx.workspaces.get = async (id) => (id === run.contextWorkspaceId ? null : getWorkspace(id));
  f.ctx.sessions.query = async (input) => {
    if (input?.workspaceId === run.contextWorkspaceId)
      throw new Error(`Workspace not found: ${run.contextWorkspaceId}`);
    return { items: [], nextCursor: null };
  };
  expect(await runsReconcile.run(f.ctx, { runId: wakeId, decision: "abandon" })).toMatchObject({ status: "abandoned" });
  f.ctx.sessions.submissions.submit = submit;
  const next = await scheduleFixtureWake(f.ctx, { ...f.task, key: "another-topic" });
  expect(await dispatch(f.ctx, next.wakeId)).toMatchObject({ status: "submitted" });
});

for (const retainedSession of [false, true]) {
  test(`deletion wins against wake publication with retained session = ${retainedSession}`, async () => {
    const f = await fixture();
    if (retainedSession) {
      const run = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "prior", prompt: "Check progress." });
      f.receipts.get(run.admissionKey!)!.status = "completed";
    }
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const commit = f.ctx.storage.records.commit;
    f.ctx.storage.records.commit = async (group) => {
      if (group.edits.some((edit) => edit.recordId.includes("scheduled-wake:"))) {
        held.resolve();
        await release.promise;
      }
      return commit(group);
    };
    const pending = scheduleWake.run(f.ctx, f.task);
    await held.promise;
    try {
      expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({ deleted: !retainedSession });
    } finally {
      release.resolve();
    }
    await expect(pending).rejects.toThrow();
    expect((await listScheduledWakes.run(f.ctx, {})).items).toEqual([]);
    expect(f.enqueued).toHaveLength(0);
  });
}

for (const action of ["cancel", "delete"] as const) {
  test(`${action} closes the host job even when its enqueue response was lost`, async () => {
    const f = await fixture();
    f.loseEnqueue();
    await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Automation response lost");
    const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
    if (action === "cancel") await cancelScheduledWake.run(f.ctx, { wakeId });
    else await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision);
    expect(f.jobs.get("job-1")?.status).toBe("cancelled");
    expect(f.enqueued).toHaveLength(1);
    expect(await dispatch(f.ctx, wakeId)).toMatchObject({ status: "cancelled" });
    expect(f.inputs).toHaveLength(0);
  });
}

test("deleting Supervisor finishes interrupted wake cancellation in the first attempt", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const cancel = f.ctx.automation.cancel;
  f.ctx.automation.cancel = async () => {
    throw new Error("Automation transport unavailable");
  };
  await expect(cancelScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("Automation transport unavailable");
  f.ctx.automation.cancel = cancel;
  expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({ deleted: true });
  expect(f.jobs.get("job-1")?.status).toBe("cancelled");
});

for (const action of ["cancel", "delete"] as const) {
  test(`${action} succeeds when the host refused to admit the wake`, async () => {
    const f = await fixture();
    const enqueue = f.ctx.automation.enqueue;
    f.ctx.automation.enqueue = async () => {
      throw Object.assign(new Error("Automation run rate limit exceeded."), { code: "automation_rate_limited" });
    };
    await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("rate limit");
    const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
    if (action === "cancel") {
      expect(await cancelScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "cancelled" });
      f.ctx.automation.enqueue = enqueue;
      expect(await cancelScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "cancelled" });
    } else {
      expect(await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision)).toMatchObject({ deleted: true });
    }
    expect(f.enqueued).toHaveLength(0);
  });
}

for (const action of ["cancel", "delete"] as const) {
  test(`${action} fences a concurrent attempt before it can enqueue a host job`, async () => {
    const f = await fixture();
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const commit = f.ctx.storage.records.commitIfCurrent;
    f.ctx.storage.records.commitIfCurrent = async (group) => {
      if (group.edits.some((edit) => edit.set?.["/reservation"])) {
        held.resolve();
        await release.promise;
      }
      return commit(group);
    };
    const pending = scheduleWake.run(f.ctx, f.task);
    await held.promise;
    try {
      const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
      if (action === "cancel") await cancelScheduledWake.run(f.ctx, { wakeId });
      else await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision);
    } finally {
      release.resolve();
    }
    await expect(pending).rejects.toThrow();
    expect(f.enqueued).toHaveLength(0);
  });
}

test("a job accepted after cancellation cleanup is cancelled by the scheduling call", async () => {
  const f = await fixture();
  const enqueue = f.ctx.automation.enqueue;
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let first = true;
  f.ctx.automation.enqueue = async (input) => {
    if (!first) {
      throw Object.assign(new Error("Automation run rate limit exceeded."), { code: "automation_rate_limited" });
    }
    first = false;
    held.resolve();
    await release.promise;
    return enqueue(input);
  };
  const scheduling = scheduleWake.run(f.ctx, f.task);
  await held.promise;
  try {
    const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
    expect(await cancelScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "cancelled" });
  } finally {
    release.resolve();
  }
  await expect(scheduling).rejects.toThrow("wake was cancelled");
  expect(f.jobs.get("job-1")?.status).toBe("cancelled");
});

test("scheduling reports cancellation when it loses the race after the host accepts the job", async () => {
  const f = await fixture();
  const enqueue = f.ctx.automation.enqueue;
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let first = true;
  f.ctx.automation.enqueue = async (input) => {
    const job = { ...(await enqueue(input)) };
    if (first) {
      first = false;
      held.resolve();
      await release.promise;
    }
    return job;
  };
  const scheduling = scheduleWake.run(f.ctx, f.task);
  await held.promise;
  try {
    const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
    await cancelScheduledWake.run(f.ctx, { wakeId });
  } finally {
    release.resolve();
  }
  await expect(scheduling).rejects.toThrow("wake was cancelled");
  expect(f.jobs.get("job-1")?.status).toBe("cancelled");
});

test("cancellation also closes an attempt saved after reading the wake", async () => {
  const f = await fixture();
  f.failEnqueue();
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("Automation unavailable");
  const { wakeId } = (await listScheduledWakes.run(f.ctx, {})).items[0]!;
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const commit = f.ctx.storage.records.commit;
  f.ctx.storage.records.commit = async (group) => {
    if (group.edits.some((edit) => edit.deleted)) {
      held.resolve();
      await release.promise;
    }
    return commit(group);
  };
  const cancellation = cancelScheduledWake.run(f.ctx, { wakeId });
  await held.promise;
  try {
    const first = await retryScheduledWake.run(f.ctx, { wakeId });
    if (!("id" in first)) throw new Error("Expected a host job.");
    f.jobs.get(first.id)!.status = "failed";
    expect(await retryScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ id: "job-2", status: "queued" });
  } finally {
    release.resolve();
  }
  expect(await cancellation).toMatchObject({ status: "cancelled" });
  expect(f.jobs.get("job-2")?.status).toBe("cancelled");
});

test("a wake belonging to a deleted Supervisor cannot start under its replacement", async () => {
  const f = await fixture();
  const prior = profileGeneration(f.agent);
  const original = await scheduleFixtureWake(f.ctx, f.task);
  await deleteAgent(f.ctx, f.agent.id, f.agent.configRevision);
  expect(f.jobs.get(original.id)?.status).toBe("cancelled");
  const replacement = await createAgent(f.ctx, {
    workspaceId: f.agent.workspaceId,
    name: f.agent.name,
    harness: f.agent.harness,
    identity: "New Supervisor instructions.",
  });
  expect(replacement.id).toBe(f.agent.id);
  expect(profileGeneration(replacement)).not.toBe(prior);
  expect(await dispatch(f.ctx, original.wakeId)).toMatchObject({ status: "cancelled" });
  await expect(scheduleWake.run(f.ctx, f.task)).rejects.toThrow("deleted wake");
  expect(await scheduleWake.run(f.ctx, { ...f.task, key: "new-supervisor-decision" })).toMatchObject({
    status: "queued",
  });
  expect(f.inputs).toHaveLength(0);
});

test("listing and retry keep a saved request ID when its receipt cannot be refreshed", async () => {
  const f = await fixture();
  const wake = await scheduleFixtureWake(f.ctx, f.task);
  await dispatch(f.ctx, wake.wakeId);
  f.jobs.get(wake.id)!.status = "failed";
  f.ctx.sessions.submissions.get = async () => {
    throw new Error("Session receipt unavailable");
  };
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([
    { wakeId: wake.wakeId, requestId: "r1", status: "succeeded" },
  ]);
  expect(await retryScheduledWake.run(f.ctx, { wakeId: wake.wakeId })).toMatchObject({
    requestId: "r1",
    status: "succeeded",
  });
  const opened: string[] = [];
  f.ctx.sessions.get = async () => ({ id: "s1", title: "Supervisor", status: "completed" }) as never;
  f.ctx.navigation.open = (target) => {
    if (target.kind === "page" && target.resource) opened.push(target.resource.id);
  };
  await activityOpen.run(f.ctx, { itemId: wake.wakeId, agentId: f.agent.id });
  expect(opened).toEqual(["s1"]);
});

test("Activity preserves a wake's completed status after its session is deleted", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  await dispatch(f.ctx, wakeId);
  const run = await readRun(f.ctx.storage, wakeId);
  f.receipts.get(run.admissionKey!)!.status = "completed";
  await refreshRun(f.ctx, wakeId);
  f.ctx.sessions.submissions.get = async () => {
    throw new Error("expired_submission_key");
  };
  f.ctx.sessions.get = async () => null;
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
    { id: wakeId, status: "completed", needsResolution: false, canReply: false },
  ]);
});

for (const missing of [true, false]) {
  test(`Activity retains the confirmed terminal wake status when its receipt is ${missing ? "missing" : "unavailable"}`, async () => {
    const f = await fixture();
    const { wakeId } = await scheduleWake.run(f.ctx, f.task);
    await dispatch(f.ctx, wakeId);
    const run = await readRun(f.ctx.storage, wakeId);
    f.receipts.get(run.admissionKey!)!.status = "completed";
    await refreshRun(f.ctx, wakeId);
    f.ctx.sessions.submissions.get = async () => {
      if (!missing) throw new Error("Receipt lookup unavailable");
      return null;
    };
    expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
      { id: wakeId, status: "completed", needsResolution: false },
    ]);
  });
}

test("Activity shows a scheduled reply and its accepted request survives loss of the host job", async () => {
  const f = await fixture();
  const wake = await scheduleFixtureWake(f.ctx, f.task);
  const result = await dispatch(f.ctx, wake.wakeId);
  expect(result).toHaveProperty("id", wake.wakeId);
  const run = await readRun(f.ctx.storage, wake.wakeId);
  await expect(cancelScheduledWake.run(f.ctx, { wakeId: run.id })).rejects.toThrow("wake has already started");
  f.jobs.delete(wake.id);
  const expected = { wakeId: run.id, requestId: run.requestId, status: "succeeded" };
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([expected]);
  expect(await retryScheduledWake.run(f.ctx, { wakeId: run.id })).toMatchObject(expected);
  expect(await scheduleWake.run(f.ctx, f.task)).toMatchObject(expected);
  expect(f.enqueued).toHaveLength(1);
  f.ctx.sessions.listActivity = async (id) => plannerActivity(id);
  const reply = "**Which release should I prepare?**";
  const receipt = f.receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["reply"];
  f.ctx.sessions.getConversation = async () => ({
    session: (await f.ctx.sessions.get(receipt.sessionId))!,
    messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: reply }] }],
  });
  expect((await activityList.run(f.ctx, { agentId: f.agent.id })).items).toMatchObject([
    {
      actions: [{ id: "change" }],
      actor: { name: f.agent.name },
      isAutomated: true,
      markdown: "",
      answer: { text: reply },
    },
  ]);
});

test("cancellation wins the race before a scheduled task reserves Supervisor", async () => {
  const f = await fixture();
  const { wakeId } = await scheduleWake.run(f.ctx, f.task);
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const commit = f.ctx.storage.records.commit;
  f.ctx.storage.records.commit = async (group) => {
    if (group.edits.some((edit) => edit.recordId === f.ctx.storage.records.id(`run:${wakeId}`) && edit.replace)) {
      held.resolve();
      await release.promise;
    }
    return commit(group);
  };
  const pending = dispatch(f.ctx, wakeId);
  await held.promise;
  try {
    expect(await cancelScheduledWake.run(f.ctx, { wakeId })).toMatchObject({ status: "cancelled" });
  } finally {
    release.resolve();
  }
  await expect(pending).rejects.toThrow();
  expect((await listScheduledWakes.run(f.ctx, {})).items).toMatchObject([{ wakeId, status: "cancelled" }]);
  await expect(retryScheduledWake.run(f.ctx, { wakeId })).rejects.toThrow("wake was cancelled");
  expect(await dispatch(f.ctx, wakeId, "another-job")).toMatchObject({ status: "cancelled" });
  expect(f.inputs).toHaveLength(0);
  expect(
    await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "manual", prompt: "Check progress." }),
  ).toMatchObject({
    status: "submitted",
    requestId: "r1",
  });
});

test("Activity lists queued wakes alongside routines by local due time and removes cancelled wakes", async () => {
  const f = await fixture();
  const read = async () => (await activityList.run(f.ctx, { agentId: f.agent.id })).upcoming;
  const routines = await read();
  expect(routines).toHaveLength(2);
  // Jobs on other devices can fill the first page in creation order.
  for (let i = 0; i < 100; i++)
    f.jobs.set(`other-${i}`, { id: `other-${i}`, status: "queued", notBefore: f.task.at } as AutomationRun);
  const delayed = await scheduleFixtureWake(f.ctx, { ...f.task, key: "delayed" });
  const later = await scheduleFixtureWake(f.ctx, { ...f.task, at: new Date(Date.now() + 86400000).toISOString() });
  const soon = await scheduleFixtureWake(f.ctx, {
    key: "soon",
    prompt: "Review CI.\nFurther details",
    at: new Date(Date.now() + 60000).toISOString(),
  });
  const failed = await scheduleFixtureWake(f.ctx, { ...f.task, key: "failed", at: soon.notBefore! });
  f.jobs.get(failed.id)!.status = "failed";
  const waiting = { id: delayed.wakeId, kind: "wake" as const, title: f.task.prompt, dueAt: delayed.notBefore! };
  const first = { id: soon.wakeId, kind: "wake" as const, title: "Review CI.", dueAt: soon.notBefore! };
  const last = { id: later.wakeId, kind: "wake" as const, title: f.task.prompt, dueAt: later.notBefore! };
  expect(await read()).toEqual([waiting, first, ...routines, last].sort((a, b) => a.dueAt.localeCompare(b.dueAt)));
  await cancelScheduledWake.run(f.ctx, { wakeId: soon.wakeId });
  expect(await read()).toEqual([waiting, ...routines, last].sort((a, b) => a.dueAt.localeCompare(b.dueAt)));
});
