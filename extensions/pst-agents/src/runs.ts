import type {
  CommandContext,
  ExtensionContextBase,
  ExtensionStorageApi,
  ResourceRef,
  SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { resolveChoice } from "./agent-profiles";
import { AgentOff, requireEnabledAgent, withEnabledAgent } from "./agent-state";
import { changed } from "./events";
import {
  type Agent,
  agentRef,
  loadAgent,
  requireDevice,
  requireExecutionWorkspace,
  requireProfileGeneration,
} from "./profiles";
import { routineAdmissionGuard } from "./routine-store";
import {
  isExpired,
  isTerminalRequest,
  RunReceiptUnavailable,
  recordExpired,
  recoverMissingRunReceipt,
  recoverUnavailableRunReceipt,
  saveRunRefusal,
} from "./run-expiry";
import {
  beginScheduledAdmission,
  currentAdmissionOwner,
  requireAdmissionOwner,
  requireScheduledSnapshot,
  unconfirmedScheduledAdmission,
  WakeAdmissionOwnerMismatch,
} from "./run-owner";
import {
  type AgentRun,
  checkRepeatedWake,
  createRunIntent,
  isMatchingRunReceipt,
  loadRun,
  loadTask,
  type RunTrigger,
  runSchema,
  type WakeRequest,
  wakeSchema,
} from "./run-schema";
import {
  AgentBusy,
  checkActiveRun,
  checkCompetingRun,
  checkPendingReply,
  markUnconfirmedReply,
  matchesThread,
  replyTarget,
  replyThread,
  retryReply,
  UnresolvedRun,
} from "./run-thread";
import { bindRunWorkspace } from "./run-workspace";
import { hash, runKey, StaleRevision, saveRecords, stageMarkdown, wakeRunId } from "./storage";
import { planOpening } from "./supervisor-defaults";

export const runKind = "persistent-agent-run";
const admissions = new Map<string, Promise<AgentRun>>();

export { type AgentRun, loadRun, loadTask } from "./run-schema";

export { hash } from "./storage";

export const scheduledWakeRunId = (agentId: string, key: string) => hash(JSON.stringify(["scheduled", agentId, key]));

const flightId = (projectId: string, id: string) => `${projectId}/${id}`;

export function projectRunStatus<T extends string>(projectId: string, id: string, status: T) {
  return status === "uncertain" && admissions.has(flightId(projectId, id)) ? "submitting" : status;
}

function runState(run: AgentRun): AgentRun {
  return { ...run, status: projectRunStatus(run.projectId, run.id, run.status) };
}

export async function readRun(storage: ExtensionStorageApi, id: string) {
  const saved = await loadRun(storage, id);
  if (!saved) throw new Error("Run not found.");
  return runState(saved.run);
}

export function runRef(ctx: ExtensionContextBase, run: AgentRun): ResourceRef {
  return { type: runKind, id: run.id, projectId: ctx.projectId, extensionId: ctx.extensionId };
}

export { isTerminalRequest } from "./run-expiry";

export async function refreshRun(ctx: ExtensionContextBase, id: string) {
  return (await refreshRunWithEvidence(ctx, id)).run;
}

async function refreshRunWithEvidence(ctx: ExtensionContextBase, id: string) {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  const { agent } = await loadAgent(ctx.storage, saved.run.agentId);
  await requireDevice(ctx, agent);
  if (!saved.run.admissionKey || saved.run.status === "abandoned") return { run: runState(saved.run) };
  let receipt: SessionSubmissionReceipt | null;
  try {
    receipt = await ctx.sessions.submissions.get({ key: saved.run.admissionKey });
  } catch (error) {
    return { run: await recoverUnavailableRunReceipt(ctx, saved, error) };
  }
  if (!receipt) return { run: await recoverMissingRunReceipt(ctx, saved) };
  return { run: await saveReceipt(ctx, saved, receipt), receipt };
}

async function saveReceipt(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
  receipt: SessionSubmissionReceipt,
) {
  const run = saved.run;
  if (run.status === "abandoned") return run;
  if (!isMatchingRunReceipt(run, receipt)) throw new Error("The host receipt does not match this run.");
  const updated: AgentRun = {
    ...run,
    status: "submitted",
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    requestStatus: receipt.status,
    ...(receipt.exitCause ? { exitCause: receipt.exitCause } : {}),
  };
  if (run.targetSessionId) delete updated.reason;
  if (JSON.stringify(run) !== JSON.stringify(updated)) {
    try {
      await saveRecords(ctx.storage, [
        { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated },
      ]);
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      const current = (await loadRun(ctx.storage, run.id))!;
      if (current.run.requestId) return current.run;
      return saveReceipt(ctx, current, receipt);
    }
  }
  return updated;
}

export { AgentBusy, UnresolvedRun } from "./run-thread";

// A person can start or continue a thread while Supervisor works in another one.
// The new run links to the newest unfinished run it overlapped, so automated wakes
// still wait for every request that was running when it started.
async function ensureAvailable(ctx: ExtensionContextBase, agent: Agent, manual: boolean, thread?: AgentRun) {
  let id = agent.activeRunId;
  let latest: string | undefined;
  let overlapped: AgentRun | undefined;
  while (id) {
    const saved = (await loadRun(ctx.storage, id))?.run;
    if (!saved) break;
    latest ??= saved.createdAt;
    const step = await inspectRun(ctx, runState(saved), manual, thread);
    if (!("next" in step)) return { latest, prior: overlapped ?? step.prior };
    overlapped ??= step.overlapped;
    id = step.next;
  }
  return { latest, prior: overlapped };
}

type AvailabilityStep = { next: string | null; overlapped?: AgentRun } | { prior: AgentRun | undefined };

async function inspectRun(
  ctx: ExtensionContextBase,
  saved: AgentRun,
  manual: boolean,
  thread?: AgentRun,
): Promise<AvailabilityStep> {
  const pending = admissions.get(flightId(ctx.projectId, saved.id));
  // Publishing a second intent changes the agent revision. Wait for the host
  // to accept the first one, without waiting for its conversation to finish.
  if (pending && !manual) throw new AgentBusy("This agent is starting a request.");
  if (pending) await pending;
  const { run, receipt } = await refreshForAvailability(ctx, saved);
  if (manual && !receipt && run.status === "uncertain" && !run.requestId) {
    if (run.triggerKind === "scheduled" && run.submissionStarted)
      throw new UnresolvedRun(unconfirmedScheduledAdmission);
    checkPendingReply(run);
  }
  // A completed reply can still have an unfinished predecessor in another thread.
  if (isTerminalRequest(run) || run.status === "abandoned" || run.status === "refused") {
    return { next: run.previousRunId ?? null };
  }
  if (manual && !matchesThread(run, thread)) return { next: run.previousRunId ?? null, overlapped: run };
  return { prior: await checkActiveRun(ctx, run, receipt, thread) };
}

async function refreshForAvailability(ctx: ExtensionContextBase, saved: AgentRun) {
  if (isTerminalRequest(saved) || saved.status === "abandoned" || saved.status === "refused") return { run: saved };
  try {
    return await refreshRunWithEvidence(ctx, saved.id);
  } catch (error) {
    if (!(error instanceof RunReceiptUnavailable) || saved.triggerKind !== "scheduled" || !saved.sessionId) throw error;
    return { run: saved, receipt: undefined };
  }
}

function admitSavedRun(ctx: CommandContext, saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>) {
  const flight = flightId(ctx.projectId, saved.run.id);
  const existing = admissions.get(flight);
  if (existing) return existing;
  const pending = performAdmission(ctx, saved).catch(async (error) => {
    // Preflight can fail after publication but before the host submission starts.
    await markUnconfirmedReply(ctx, saved).catch(() => undefined);
    throw error;
  });
  admissions.set(flight, pending);
  const release = () => {
    if (admissions.get(flight) === pending) admissions.delete(flight);
  };
  void pending.then(release, release);
  return pending;
}

async function performAdmission(ctx: CommandContext, saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>) {
  const { run } = saved;
  if (!run.admissionKey || run.status === "refused" || run.status === "abandoned") return runState(run);
  const key = run.admissionKey;
  const { agent } = await loadAgent(ctx.storage, run.agentId);
  let bound = saved;
  await requireDevice(ctx, agent);
  ctx.signal.throwIfAborted();
  try {
    const prior = await ctx.sessions.submissions.get({ key: run.admissionKey });
    if (prior) return await saveReceipt(ctx, saved, prior);
    if (run.requestId) return runState(run);
    if (run.triggerKind === "scheduled" && run.submissionStarted) {
      return { ...runState(run), reason: unconfirmedScheduledAdmission };
    }
    await requireAdmissionOwner(ctx, run);
    const receipt = await withEnabledAgent(ctx, run.agentId, async ({ agent, record }) => {
      if (run.triggerKind === "scheduled") requireScheduledSnapshot(run, agent);
      const submission = {
        ...(await routineAdmissionGuard(ctx, run)),
        key,
        precondition: { recordId: record.recordId, revision: record.revision },
        prompt:
          planOpening +
          (run.profileInstructions ? `${run.profileInstructions}\n\n` : "") +
          (await loadTask(ctx.storage, saved)),
        attachments: run.attachments?.map(({ fileId }) => ({ file_id: fileId })),
      };
      if (run.threadId) {
        const target = await replyTarget(ctx, agent, run, run.threadId);
        return ctx.sessions.submissions.submit({ ...submission, target });
      }
      bound = await bindRunWorkspace(ctx, saved, runRef(ctx, run));
      if (bound.run.requestId || bound.run.status === "refused" || bound.run.status === "abandoned") return null;
      const input = {
        ...submission,
        target: {
          kind: "new" as const,
          title: "supervisor: New task",
          workspaceId: bound.run.contextWorkspaceId!,
          harness: {
            harnessId: run.harness,
            ...(run.model ? { model: run.model } : {}),
            ...(run.params ? { params: run.params } : {}),
          },
          anchors: [
            { ...agentRef(ctx, { ...agent, name: run.agentName ?? agent.name }), role: "primary" as const },
            { ...runRef(ctx, run), role: "context" as const },
          ],
        },
      };
      if (run.triggerKind === "scheduled") {
        await requireAdmissionOwner(ctx, bound.run);
        bound = await beginScheduledAdmission(ctx, bound);
        if (bound.run.status !== "uncertain") return null;
      }
      return ctx.sessions.submissions.submit(input);
    });
    return receipt ? await saveReceipt(ctx, bound, receipt) : runState(bound.run);
  } catch (error) {
    if (error instanceof WakeAdmissionOwnerMismatch) throw error;
    if (isExpired(error)) return recordExpired(ctx, bound);
    if (error instanceof AgentOff || (error instanceof Error && error.name === "SessionCreateRefused")) {
      try {
        await saveRunRefusal(ctx, bound, error.message);
      } catch {
        /* Another worker may have saved the same exact receipt. */
      }
    }
    await markUnconfirmedReply(ctx, bound).catch(() => undefined);
    // A lost response remains recoverable through the durable host key, including after reload.
    return (await loadRun(ctx.storage, run.id))?.run ?? run;
  }
}

export async function wakeAgent(ctx: CommandContext, input: WakeRequest, trigger: RunTrigger = { kind: "manual" }) {
  const request = wakeSchema.parse(input);
  const send = () => submitWake(ctx, request, trigger);
  if (trigger.kind === "manual") return retryReply(ctx, send);
  return send();
}

async function submitWake(ctx: CommandContext, request: WakeRequest, trigger: RunTrigger) {
  const prompt = request.prompt;
  const { agent, record } = await loadAgent(ctx.storage, request.agentId);
  await requireDevice(ctx, agent);
  const [id, promptHash] = await Promise.all([
    trigger.kind === "scheduled" ? scheduledWakeRunId(agent.id, request.key) : wakeRunId(agent.id, request.key),
    hash(prompt),
  ]);
  const previous = await ctx.storage.records.read(ctx.storage.records.id(runKey(id)));
  if (previous.deleted) throw new Error("This task key was erased. Start a new task with a new key.");
  if (previous.exists) {
    const existing = { record: previous, run: runSchema.parse(previous.value) };
    checkRepeatedWake(existing.run, promptHash, request);
    return admitSavedRun(ctx, existing);
  }
  if (trigger.kind === "scheduled") requireProfileGeneration(trigger.profileGeneration, agent);
  await requireEnabledAgent(ctx, agent.id);
  const thread = request.threadId ? await replyThread(ctx, agent.id, agent.deviceId, request.threadId) : undefined;
  const manual = trigger.kind === "manual";
  const history = await ensureAvailable(ctx, agent, manual, manual ? thread : undefined);
  if (!thread) await requireExecutionWorkspace(ctx, agent);
  const harness = thread
    ? { harnessId: thread.harness, model: thread.model, params: thread.params }
    : await resolveChoice(ctx, agent.harness);
  const instructions =
    "instructions" in harness && typeof harness.instructions === "string" ? harness.instructions.trim() : "";
  const asset = await stageMarkdown(ctx.storage, prompt);
  const receipt = createRunIntent(ctx.projectId, { ...agent, harness }, thread, trigger, id, promptHash, history);
  if (instructions) receipt.profileInstructions = instructions;
  if (request.attachments?.length) receipt.attachments = request.attachments;
  if (trigger.kind === "scheduled") receipt.admissionOwner = await currentAdmissionOwner(ctx);
  await requireDevice(ctx, agent);
  ctx.signal.throwIfAborted();
  try {
    await saveRecords(ctx.storage, [
      {
        recordId: record.recordId,
        expectedRevision: record.revision,
        set:
          trigger.kind === "scheduled"
            ? { "": { ...(record.value as Agent), activeRunId: id } }
            : { "/activeRunId": id },
      },
      { recordId: previous.recordId, expectedRevision: previous.revision, replace: receipt, asset },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const repeated = await loadRun(ctx.storage, id);
    if (!repeated) {
      await checkCompetingRun(ctx, agent, manual);
      throw error;
    }
    checkRepeatedWake(repeated.run, promptHash, request);
    return admitSavedRun(ctx, repeated);
  }
  await changed(ctx, agent.id).catch(() => undefined);
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run intent is unavailable.");
  return admitSavedRun(ctx, saved);
}

export async function retrySavedRun(
  ctx: CommandContext,
  runId: string,
  ...triggers: NonNullable<AgentRun["triggerKind"]>[]
) {
  const saved = await loadRun(ctx.storage, runId);
  if (!saved?.run.admissionKey || !saved.run.triggerKind || !triggers.includes(saved.run.triggerKind)) {
    throw new Error("This saved run cannot be retried here.");
  }
  return admitSavedRun(ctx, saved);
}

export { reconcileRun } from "./legacy-runs";

export { openRunSession } from "./run-workspace";
