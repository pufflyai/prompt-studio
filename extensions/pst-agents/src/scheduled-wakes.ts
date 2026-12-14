import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { wakePrompt } from "./commands";
import { scheduledWakeIndex } from "./indexes";
import {
  loadAgent,
  profileGeneration,
  projectAgents,
  requireDevice,
  requireLocalProject,
  requireProfileGeneration,
} from "./profiles";
import { wakeSchema } from "./run-schema";
import { hash, loadRun, refreshRun, retrySavedRun, scheduledWakeRunId, wakeAgent } from "./runs";
import {
  cancelWakeJobs,
  readScheduledWake,
  readWakeOwner,
  rememberWakeAttempt,
  reserveWakeAttempt,
  type ScheduledWake,
  saveScheduledWake,
  scheduledWakeCommandId,
  scheduledWakeDispatchId,
  wakeAutomationInput,
} from "./scheduled-wake-store";
import { readMarkdown, runKey, saveRecords } from "./storage";

const scheduledWake = wakeSchema.pick({ agentId: true, key: true, prompt: true }).extend({
  at: z.iso.datetime({ offset: true }),
});

// The public host contract keeps completed automation jobs and their keys for 30 days.
const jobRetentionMs = 30 * 24 * 60 * 60 * 1000;
const wakeIdParam = params.text({ required: true, label: l10n("wakes.id", "Scheduled wake ID") });
const wakeIdSchema = z.string().regex(/^[a-f0-9]{64}$/);

const settings = {
  agentId: params.text({ required: true, label: l10n("agents.agent", "Supervisor") }),
  at: params.text({ required: true, label: l10n("wakes.at", "Wake time (ISO timestamp with time zone)") }),
  key: params.text({ required: true, label: l10n("agents.wakeKey", "Request key") }),
  prompt: wakePrompt,
};

export const dispatchScheduledWake = defineCommand({
  id: scheduledWakeDispatchId,
  title: l10n("wakes.dispatch", "Start scheduled Supervisor wake"),
  automation: true,
  params: { wakeId: wakeIdParam },
  async run(ctx, input) {
    const wakeId = wakeIdSchema.parse(input.wakeId);
    const subject = ctx.invocation.authority?.subject;
    if (subject?.kind !== "automation" || subject.commandRef !== scheduledWakeCommandId) {
      throw new Error("Use wakes schedule to schedule a Supervisor wake.");
    }
    const { wake, record } = await readScheduledWake(ctx.storage, wakeId);
    if (record.deleted) return { wakeId, status: "cancelled" as const };
    if (!wake) throw new Error("Scheduled wake not found.");
    const runRecord = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
    if (runRecord.deleted || (await readWakeOwner(ctx.storage, wake)).deleted) {
      return { wakeId, status: "cancelled" as const };
    }
    if (Date.parse(wake.at) > Date.now()) throw new Error("This Supervisor wake is not due yet.");
    const prompt = await readMarkdown(ctx.storage, record.asset);
    if ((await hash(prompt)) !== wake.promptHash) throw new Error("The original wake prompt could not be verified.");
    const run = await wakeAgent(
      ctx,
      { agentId: wake.agentId, key: wake.key, prompt },
      { kind: "scheduled", profileGeneration: wake.profileGeneration },
    );
    // The host may have accepted the task before its submission response was lost.
    const receipt = run.status === "uncertain" ? await retrySavedRun(ctx, run.id, "scheduled") : run;
    if (receipt.status !== "submitted" || !receipt.requestId) {
      throw new Error(receipt.reason ?? `Supervisor has no confirmed request for run ${receipt.id}.`);
    }
    return receipt;
  },
});

async function enqueueWake(ctx: CommandContext, wakeId: string, at: string, attempt: number) {
  const reserved = await reserveWakeAttempt(ctx.storage, wakeId, attempt);
  const knownJob = reserved.job?.attempt === attempt ? reserved.job : undefined;
  if (knownJob) {
    const job = await ctx.automation.get(knownJob.id);
    if (job) return { ...job, wakeId };
  }
  if (knownJob || Date.now() - Date.parse(reserved.reservedAt) >= jobRetentionMs) {
    throw new Error("This attempt is out of the host's recovery window. Use wakes retry to try again.");
  }
  const job = await ctx.automation.enqueue(wakeAutomationInput(wakeId, at, attempt));
  await rememberWakeAttempt(ctx.storage, wakeId, job.id, attempt);
  return { ...job, wakeId };
}

async function acceptedRequest(ctx: CommandContext, wakeId: string) {
  const saved = await loadRun(ctx.storage, wakeId);
  if (!saved) return;
  if (saved.run.requestId) return saved.run.requestId;
  if (saved.run.admissionKey) {
    const receipt = await ctx.sessions.submissions.get({ key: saved.run.admissionKey }).catch(() => null);
    return receipt?.requestId;
  }
}

async function requirePendingWake(ctx: CommandContext, wakeId: string) {
  const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
  if (record.deleted) throw new Error("This wake was cancelled. Use a new key to schedule a different wake.");
  return record;
}

async function retryAttempt(ctx: CommandContext, wake: ScheduledWake) {
  const current = wake.reservation;
  if (!current) return 1;
  if (wake.job?.attempt === current.attempt) {
    const job = await ctx.automation.get(wake.job.id);
    if (job?.status === "queued" || job?.status === "running") return current.attempt;
    return current.attempt + 1;
  }
  return Date.now() - Date.parse(current.reservedAt) >= jobRetentionMs ? current.attempt + 1 : current.attempt;
}

export const scheduleWake = defineCommand({
  id: "wakes.schedule",
  title: l10n("wakes.schedule", "Schedule a one-time Supervisor wake"),
  cli: true,
  params: {
    ...settings,
    agentId: params.text({ label: l10n("agents.agent", "Supervisor") }),
  },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    let agentId = input.agentId;
    if (!agentId) {
      const agents = await projectAgents(ctx.storage);
      if (agents.length !== 1) throw new Error("Provide --agent-id to choose the Supervisor for this wake.");
      agentId = agents[0]!.id;
    }
    const wake = scheduledWake.parse({ ...input, agentId });
    const { agent } = await loadAgent(ctx.storage, wake.agentId);
    await requireDevice(ctx, agent);
    const generation = profileGeneration(agent);
    const wakeId = await scheduledWakeRunId(agent.id, wake.key);
    await requirePendingWake(ctx, wakeId);
    const at = new Date(wake.at).toISOString();
    await saveScheduledWake(
      ctx,
      {
        id: wakeId,
        agentId,
        profileGeneration: generation,
        at,
        key: wake.key,
        promptHash: await hash(wake.prompt),
        createdAt: new Date().toISOString(),
      },
      agent,
      wake.prompt,
    );
    const { wake: saved } = await readScheduledWake(ctx.storage, wakeId);
    return enqueueWake(ctx, wakeId, at, saved?.reservation?.attempt ?? 1);
  },
});

async function recoverWakeDispatch(ctx: CommandContext, wakeId: string) {
  let run = (await loadRun(ctx.storage, wakeId))?.run;
  if (run?.status === "uncertain") run = await refreshRun(ctx, wakeId);
  if (run?.requestId) return { wakeId, requestId: run.requestId, status: "succeeded" as const };
  if (run?.status === "refused" || run?.status === "abandoned") {
    const reason = run.reason ?? "Supervisor did not accept the previous request.";
    throw new Error(`${reason} Schedule a new wake with a new key after resolving the issue.`);
  }
}

export const retryScheduledWake = defineCommand({
  id: "wakes.retry",
  title: l10n("wakes.retry", "Retry a scheduled Supervisor wake"),
  cli: true,
  params: { wakeId: wakeIdParam },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    const wakeId = wakeIdSchema.parse(input.wakeId);
    const { wake } = await readScheduledWake(ctx.storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    await requirePendingWake(ctx, wakeId);
    const { agent } = await loadAgent(ctx.storage, wake.agentId);
    await requireDevice(ctx, agent);
    requireProfileGeneration(wake.profileGeneration, agent);
    const accepted = await recoverWakeDispatch(ctx, wakeId);
    if (accepted) return accepted;
    const attempt = await retryAttempt(ctx, wake);
    const recoveringUnconfirmed = attempt === wake.reservation?.attempt && attempt !== wake.job?.attempt;
    const job = await enqueueWake(ctx, wakeId, wake.at, attempt);
    if (recoveringUnconfirmed && ["failed", "rejected", "cancelled"].includes(job.status)) {
      return (await recoverWakeDispatch(ctx, wakeId)) ?? enqueueWake(ctx, wakeId, wake.at, attempt + 1);
    }
    return job;
  },
});

export const listScheduledWakes = defineCommand({
  id: "wakes.list",
  title: l10n("wakes.list", "List recent scheduled Supervisor wakes"),
  cli: true,
  params: { cursor: params.text({ label: l10n("agents.cursor", "Page cursor") }) },
  async run(ctx, { cursor }) {
    await requireLocalProject(ctx);
    const page = await ctx.storage.records.query({
      index: scheduledWakeIndex.name,
      fields: ["id"],
      limit: 25,
      cursor,
    });
    const rows = await Promise.all(
      page.records.map(async ({ fields }) => {
        const wakeId = String(fields.id);
        const { wake } = await readScheduledWake(ctx.storage, wakeId);
        if (!wake) return [];
        const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
        const requestId = !record.deleted && (await acceptedRequest(ctx, wakeId));
        const job = wake.job && (await ctx.automation.get(wake.job.id));
        const attempt = wake.reservation?.attempt;
        const awaitingConfirmation = attempt !== wake.job?.attempt;
        const jobStatus = job?.status ?? "unconfirmed";
        const status = requestId ? "succeeded" : jobStatus;
        return [
          {
            wakeId,
            agentId: wake.agentId,
            key: wake.key,
            at: wake.at,
            attempt,
            status: record.deleted ? "cancelled" : status,
            error: record.deleted || requestId ? null : job?.error,
            ...(awaitingConfirmation && !record.deleted && !requestId
              ? {
                  status: "unconfirmed",
                  error: null,
                  previousAttempt: wake.job && { attempt: wake.job.attempt, status: jobStatus },
                }
              : {}),
            ...(requestId ? { requestId } : {}),
          },
        ];
      }),
    );
    return { items: rows.flat(), nextCursor: page.cursor };
  },
});

export const cancelScheduledWake = defineCommand({
  id: "wakes.cancel",
  title: l10n("wakes.cancel", "Cancel a scheduled Supervisor wake"),
  cli: true,
  params: { wakeId: wakeIdParam },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    const wakeId = wakeIdSchema.parse(input.wakeId);
    const { wake } = await readScheduledWake(ctx.storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
    if (record.exists && !record.deleted) throw new Error("This wake has already started. Open Supervisor Activity.");
    // The wake competes for this same record before it can reserve a Supervisor task.
    if (!record.deleted) {
      await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision: record.revision, deleted: true }]);
    }
    await cancelWakeJobs(ctx, wake);
    return { wakeId, status: "cancelled" as const };
  },
});

export const scheduledWakeCommands = [
  dispatchScheduledWake,
  scheduleWake,
  retryScheduledWake,
  listScheduledWakes,
  cancelScheduledWake,
];
