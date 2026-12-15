import { type AutomationRun, type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { wakePrompt } from "./commands";
import { changed } from "./events";
import { scheduledWakeIndex } from "./indexes";
import {
  loadAgent,
  profileGeneration,
  projectAgents,
  requireDevice,
  requireLocalProject,
  requireProfileGeneration,
} from "./profiles";
import {
  expiredRunReason,
  isExpired,
  isRunSessionMissing,
  isTerminalRequest,
  RunReceiptUnavailable,
} from "./run-expiry";
import { requireAdmissionOwner, unconfirmedScheduledAdmission } from "./run-owner";
import { type AgentRun, isMatchingRunReceipt, wakeSchema } from "./run-schema";
import { hash, loadRun, refreshRun, retrySavedRun, scheduledWakeRunId, wakeAgent } from "./runs";
import {
  cancelScheduledWakeRecord,
  cancelWakeJob,
  cancelWakeJobs,
  readScheduledWake,
  readWakeOwner,
  rememberWakeAttempt,
  rememberWakeCleanup,
  reserveWakeAttempt,
  type ScheduledWake,
  saveScheduledWake,
  scheduledWakeCommandId,
  scheduledWakeDispatchId,
  wakeAutomationInput,
} from "./scheduled-wake-store";
import { readMarkdown, runKey } from "./storage";

const scheduledWake = wakeSchema.pick({ agentId: true, key: true, prompt: true }).extend({
  at: z.iso.datetime({ offset: true }),
});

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
    await changed(ctx, wake.agentId).catch(() => undefined);
    if (receipt.status !== "submitted" || !receipt.requestId) {
      throw new Error(receipt.reason ?? `Supervisor has no confirmed request for run ${receipt.id}.`);
    }
    return receipt;
  },
});

function requireWakeHost(ctx: CommandContext) {
  if (ctx.invocation.authority?.version !== 1) {
    throw new Error("Update Prompt Studio to a version that supports scheduled Supervisor wakes.");
  }
}

async function enqueueWake(ctx: CommandContext, wakeId: string, at: string, attempt: number) {
  const reserved = await reserveWakeAttempt(ctx.storage, wakeId, attempt);
  const knownJob = reserved.job?.attempt === attempt ? reserved.job : undefined;
  const existing = knownJob && (await ctx.automation.get(knownJob.id));
  if (knownJob && !existing) throw new Error("The host no longer has this attempt. Use wakes retry to try again.");
  // Reusing the enqueue key lets the host re-arm an existing queued job after a failed claim.
  const job =
    existing && existing.status !== "queued"
      ? existing
      : await ctx.automation.enqueue(wakeAutomationInput(wakeId, at, attempt));
  if (job.id !== knownJob?.id) await rememberWakeAttempt(ctx.storage, wakeId, job.id, attempt);
  const { wake } = await readScheduledWake(ctx.storage, wakeId);
  if (!wake || wake.cancelled || (await readWakeOwner(ctx.storage, wake)).deleted) {
    await cancelWakeJob(ctx, job.id);
    throw new Error("This wake was cancelled before scheduling finished.");
  }
  return { ...job, wakeId };
}

async function refreshWakeRun(ctx: CommandContext, run: AgentRun | undefined) {
  if (!run?.admissionKey || run.status === "refused" || run.status === "abandoned" || isTerminalRequest(run))
    return run;
  const updated = await refreshRun(ctx, run.id);
  if (
    updated.status !== run.status ||
    updated.requestId !== run.requestId ||
    updated.requestStatus !== run.requestStatus
  ) {
    await changed(ctx, run.agentId).catch(() => undefined);
  }
  return updated;
}

async function savedWakeOutcome(ctx: CommandContext, wakeId: string) {
  const run = (await loadRun(ctx.storage, wakeId))?.run;
  if (!run) return;
  if (run.status === "refused" || run.status === "abandoned") return { status: run.status, error: run.reason ?? null };
  // Keep the storage revision stable while the caller pages through wakes.
  if (run.admissionKey && !isTerminalRequest(run)) {
    try {
      const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
      if (isMatchingRunReceipt(run, receipt)) {
        return { status: "succeeded" as const, error: null, requestId: receipt.requestId };
      }
    } catch (error) {
      if (isExpired(error)) return { status: "refused" as const, error: expiredRunReason };
    }
    if (await isRunSessionMissing(ctx, run).catch(() => false)) {
      return { status: "refused" as const, error: expiredRunReason };
    }
  }
  if (run.requestId) return { status: "succeeded" as const, error: null, requestId: run.requestId };
  if (run.sessionId) return { status: "succeeded" as const, error: null, sessionId: run.sessionId };
  if (run.submissionStarted) return { status: "unconfirmed" as const, error: unconfirmedScheduledAdmission };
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
  // An unconfirmed job can stay queued indefinitely. Recover by enqueue key before advancing.
  return current.attempt;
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
    requireWakeHost(ctx);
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
        deviceId: agent.deviceId,
        profileGeneration: generation,
        at,
        key: wake.key,
        promptHash: await hash(wake.prompt),
        createdAt: new Date().toISOString(),
      },
      agent,
      wake.prompt,
    );
    const outcome = await savedWakeOutcome(ctx, wakeId);
    if (outcome) return { wakeId, ...outcome };
    const { wake: saved } = await readScheduledWake(ctx.storage, wakeId);
    return enqueueWake(ctx, wakeId, at, saved?.reservation?.attempt ?? 1);
  },
});

async function recoverWakeDispatch(ctx: CommandContext, wakeId: string) {
  const prior = (await loadRun(ctx.storage, wakeId))?.run;
  const run = await refreshWakeRun(ctx, prior).catch((error: unknown) => {
    if (prior?.requestId && error instanceof RunReceiptUnavailable) return prior;
    throw error;
  });
  if (run?.status === "abandoned") {
    throw new Error(
      "This wake is no longer tracked. Check Sessions for the original task before scheduling more work.",
    );
  }
  if (run?.status === "refused") {
    const reason = run.reason ?? "Supervisor did not accept the previous request.";
    throw new Error(`${reason} Schedule a new wake with a new key after resolving the issue.`);
  }
  if (run?.requestId) return { wakeId, requestId: run.requestId, status: "succeeded" as const };
  if (run?.sessionId) return { wakeId, sessionId: run.sessionId, status: "succeeded" as const };
  if (run) await requireAdmissionOwner(ctx, run);
  if (run?.submissionStarted) throw new Error(unconfirmedScheduledAdmission);
}

export const retryScheduledWake = defineCommand({
  id: "wakes.retry",
  title: l10n("wakes.retry", "Retry a scheduled Supervisor wake"),
  cli: true,
  params: { wakeId: wakeIdParam },
  async run(ctx, input) {
    requireWakeHost(ctx);
    await requireLocalProject(ctx);
    const wakeId = wakeIdSchema.parse(input.wakeId);
    const { wake } = await readScheduledWake(ctx.storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    await requireDevice(ctx, wake);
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
    const { deviceId } = await ctx.workspaces.getCapacity();
    const page = await ctx.storage.records.query({
      index: scheduledWakeIndex.name,
      where: { field: "deviceId", op: "eq", value: deviceId },
      fields: ["id"],
      limit: 25,
      cursor,
    });
    const rows = await Promise.all(
      page.records.map(async ({ fields }) => {
        const wakeId = String(fields.id);
        const { wake } = await readScheduledWake(ctx.storage, wakeId);
        if (!wake || wake.deviceId !== deviceId) return [];
        const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
        const attempt = wake.reservation?.attempt;
        const summary = { wakeId, agentId: wake.agentId, key: wake.key, at: wake.at, attempt };
        if (record.deleted) return [{ ...summary, status: "cancelled" as const, error: null }];
        const saved = await savedWakeOutcome(ctx, wakeId).catch(() => undefined);
        if (saved) return [{ ...summary, ...saved }];
        let job: AutomationRun | undefined;
        if (wake.job) {
          try {
            job = await ctx.automation.get(wake.job.id);
          } catch (error) {
            return [
              {
                ...summary,
                status: "unconfirmed" as const,
                error: {
                  code: "automation_lookup_failed",
                  message: error instanceof Error ? error.message : "Could not check the scheduled wake.",
                  retryable: true,
                },
              },
            ];
          }
        }
        const status = job?.status ?? "unconfirmed";
        if (attempt !== wake.job?.attempt) {
          return [
            {
              ...summary,
              status: "unconfirmed" as const,
              error: null,
              previousAttempt: wake.job && { attempt: wake.job.attempt, status },
            },
          ];
        }
        return [{ ...summary, status, error: job?.error }];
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
    const wake = await cancelScheduledWakeRecord(ctx, wakeId);
    await cancelWakeJobs(ctx, wake);
    if (!wake.cleanupCompleted) await rememberWakeCleanup(ctx.storage, wakeId);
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
