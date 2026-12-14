import type {
  CommandContext,
  ExtensionContextBase,
  ExtensionStorageApi,
  ResourceRef,
  SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { sessionBrowser } from "@pstdio/sdk/extensions";
import { AgentOff, requireEnabledAgent, withEnabledAgent } from "./agent-state";
import { changed } from "./events";
import { agentRef, loadAgent, profileGeneration, requireDevice, requireExecutionWorkspace } from "./profiles";
import { loadRoutine } from "./routine-store";
import { isExpired, isTerminalRequest, recordExpired } from "./run-expiry";
import {
  type AgentRun,
  checkRepeatedWake,
  createRunIntent,
  type RunTrigger,
  runSchema,
  type WakeRequest,
  wakeSchema,
} from "./run-schema";
import { bindRunWorkspace } from "./run-workspace";
import { readMarkdown, runKey, StaleRevision, saveRecords, stageMarkdown } from "./storage";

export const runKind = "persistent-agent-run";
const admissions = new Map<string, Promise<AgentRun>>();
const activeStatuses = new Set(["queued", "in_progress", "awaiting_input"]);

export type { AgentRun } from "./run-schema";

export async function hash(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const wakeRunId = (agentId: string, key: string) => hash(JSON.stringify([agentId, key]));
export const scheduledWakeRunId = (jobId: string) => hash(JSON.stringify(["scheduled", jobId]));

const flightId = (projectId: string, id: string) => `${projectId}/${id}`;

export function projectRunStatus<T extends string>(projectId: string, id: string, status: T) {
  return status === "uncertain" && admissions.has(flightId(projectId, id)) ? "submitting" : status;
}

function runState(run: AgentRun): AgentRun {
  return { ...run, status: projectRunStatus(run.projectId, run.id, run.status) };
}

export async function loadRun(storage: ExtensionStorageApi, id: string) {
  const record = await storage.records.read(storage.records.id(runKey(id)));
  if (!record.exists || record.deleted) return null;
  return { record, run: runSchema.parse(record.value) };
}

export async function readRun(storage: ExtensionStorageApi, id: string) {
  const saved = await loadRun(storage, id);
  if (!saved) throw new Error("Run not found.");
  return runState(saved.run);
}

function runRef(ctx: ExtensionContextBase, run: AgentRun): ResourceRef {
  return { type: runKind, id: run.id, projectId: ctx.projectId, extensionId: ctx.extensionId };
}

export { isTerminalRequest } from "./run-expiry";
export async function refreshRun(ctx: ExtensionContextBase, id: string) {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  const { agent } = await loadAgent(ctx.storage, saved.run.agentId);
  await requireDevice(ctx, agent);
  if (!saved.run.admissionKey) return runState(saved.run);
  let receipt: SessionSubmissionReceipt | null;
  try {
    receipt = await ctx.sessions.submissions.get({ key: saved.run.admissionKey });
  } catch (error) {
    if (isExpired(error)) return recordExpired(ctx, saved);
    throw error;
  }
  if (!receipt) {
    if (saved.run.sessionId && !isTerminalRequest(saved.run) && (await ctx.sessions.get(saved.run.sessionId)) === null)
      return recordExpired(ctx, saved);
    return saved.run;
  }
  return saveReceipt(ctx, saved, receipt);
}

async function saveReceipt(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
  receipt: SessionSubmissionReceipt,
) {
  const run = saved.run;
  if (
    receipt.projectId !== run.projectId ||
    receipt.deviceId !== run.deviceId ||
    (run.requestId && (receipt.requestId !== run.requestId || receipt.sessionId !== run.sessionId))
  ) {
    throw new Error("The host receipt does not match this run.");
  }
  const updated: AgentRun = {
    ...run,
    status: "submitted",
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    requestStatus: receipt.status,
    ...(receipt.exitCause ? { exitCause: receipt.exitCause } : {}),
  };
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

export class AgentBusy extends Error {}

async function ensureAvailable(ctx: ExtensionContextBase, activeRunId: string | null) {
  if (!activeRunId) return;
  if (admissions.has(flightId(ctx.projectId, activeRunId))) throw new AgentBusy("This agent is starting a request.");
  const saved = await readRun(ctx.storage, activeRunId);
  if (isTerminalRequest(saved) || saved.status === "abandoned") return;
  const active = await refreshRun(ctx, activeRunId);
  if (active.status === "refused") return;
  if (active.admissionKey) {
    if (!isTerminalRequest(active)) throw new AgentBusy("This agent already has an active request.");
    return;
  }
  if (active.status === "uncertain") throw new AgentBusy("Review and resolve the uncertain run before waking again.");
  if (active.status === "submitting") throw new AgentBusy("This agent is starting a session.");
  if (active.status === "submitted" && active.sessionId) {
    const session = await ctx.sessions.get(active.sessionId);
    if (session && activeStatuses.has(session.status)) throw new AgentBusy("This agent already has an active session.");
  }
}

const legacyTaskBoundary = "\n\n## Current task\n\n";
export const loadTask = async (
  storage: ExtensionStorageApi,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
) => {
  const markdown = await readMarkdown(storage, saved.record.asset);
  if ((await hash(markdown)) === saved.run.promptHash) return markdown;
  // Older queued wakes saved one formatted payload. Recover the exact task only when its saved digest agrees.
  const divider = markdown.indexOf(legacyTaskBoundary);
  const task = divider < 0 ? "" : markdown.slice(divider + legacyTaskBoundary.length);
  if (task && (await hash(task)) === saved.run.promptHash) return task;
  const error = new Error("The original wake task could not be verified.");
  error.name = "SessionCreateRefused";
  throw error;
};

function admitSavedRun(ctx: CommandContext, saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>) {
  const flight = flightId(ctx.projectId, saved.run.id);
  const existing = admissions.get(flight);
  if (existing) return existing;
  const pending = performAdmission(ctx, saved);
  admissions.set(flight, pending);
  const release = () => {
    if (admissions.get(flight) === pending) admissions.delete(flight);
  };
  void pending.then(release, release);
  return pending;
}

async function routineAdmissionGuard(ctx: CommandContext, run: AgentRun) {
  if (run.triggerKind !== "routine" && !run.routineId) return undefined;
  const current = run.routineId ? await loadRoutine(ctx, run.routineId) : null;
  if (!current?.routine.enabled || current.routine.revision !== run.routineRevision) {
    const error = new Error("routine_changed: This routine was paused or changed before admission.");
    error.name = "SessionCreateRefused";
    throw error;
  }
  return { recordId: current.record.recordId, revision: current.record.revision };
}

function requireScheduledProfile(expected: string | undefined, current: string) {
  if (expected === current) return;
  const error = new Error("This wake belongs to an earlier Supervisor profile.");
  error.name = "SessionCreateRefused";
  throw error;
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
    const receipt = await withEnabledAgent(ctx, run.agentId, async ({ agent, record }) => {
      if (run.triggerKind === "scheduled") requireScheduledProfile(run.profileGeneration, profileGeneration(agent));
      const submission = {
        key,
        precondition: { recordId: record.recordId, revision: record.revision },
        prompt: await loadTask(ctx.storage, saved),
        attachments: run.attachments?.map(({ fileId }) => ({ file_id: fileId })),
      };
      const routineGuard = await routineAdmissionGuard(ctx, run);
      if (run.threadId) {
        const thread = await replyThread(ctx, run.agentId, agent.deviceId, run.threadId);
        return ctx.sessions.submissions.submit({
          ...submission,
          target: { kind: "existing", sessionId: thread.sessionId },
        });
      }
      bound = await bindRunWorkspace(ctx, saved, runRef(ctx, run));
      if (bound.run.requestId || bound.run.status === "refused" || bound.run.status === "abandoned") return null;
      const input = {
        ...submission,
        ...(routineGuard ? { preconditions: [routineGuard] } : {}),
        target: {
          kind: "new" as const,
          title: "Supervisor",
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
      return ctx.sessions.submissions.submit(input);
    });
    return receipt ? await saveReceipt(ctx, bound, receipt) : runState(bound.run);
  } catch (error) {
    if (isExpired(error)) return recordExpired(ctx, bound);
    if (error instanceof AgentOff || (error instanceof Error && error.name === "SessionCreateRefused")) {
      try {
        await saveRecords(ctx.storage, [
          {
            recordId: bound.record.recordId,
            expectedRevision: bound.record.revision,
            replace: { ...bound.run, status: "refused", reason: error.message.slice(0, 512) },
          },
        ]);
      } catch {
        /* Another worker may have saved the same exact receipt. */
      }
    }
    // A lost response remains recoverable through the durable host key, including after reload.
    return (await loadRun(ctx.storage, run.id))?.run ?? run;
  }
}

function unavailableThread() {
  const error = new Error("This conversation is unavailable. Start a new thread.");
  error.name = "SessionCreateRefused";
  return error;
}

async function replyThread(ctx: CommandContext, agentId: string, deviceId: string, id: string) {
  const thread = (await loadRun(ctx.storage, id))?.run;
  if (
    !thread ||
    thread.threadId ||
    thread.agentId !== agentId ||
    thread.projectId !== ctx.projectId ||
    thread.deviceId !== deviceId ||
    thread.triggerKind === "learning"
  )
    throw unavailableThread();

  const receipt =
    !thread.sessionId && thread.admissionKey ? await ctx.sessions.submissions.get({ key: thread.admissionKey }) : null;
  const sessionId =
    thread.sessionId ??
    (receipt?.deviceId === deviceId && receipt.projectId === ctx.projectId ? receipt.sessionId : null);
  const session = sessionId ? await ctx.sessions.get(sessionId) : null;
  if (!sessionId || !session || session.archived) throw unavailableThread();
  return { ...thread, sessionId };
}

export async function wakeAgent(
  ctx: CommandContext,
  input: WakeRequest,
  trigger: RunTrigger = {
    kind: "manual",
  },
): Promise<AgentRun> {
  const request = wakeSchema.parse(input);
  const prompt = request.prompt;
  const { agent, record } = await loadAgent(ctx.storage, request.agentId);
  await requireDevice(ctx, agent);
  const [id, promptHash] = await Promise.all([
    trigger.kind === "scheduled" ? scheduledWakeRunId(trigger.jobId) : wakeRunId(agent.id, request.key),
    hash(prompt),
  ]);
  const previous = await ctx.storage.records.read(ctx.storage.records.id(runKey(id)));
  if (previous.deleted) throw new Error("This task key was erased. Start a new task with a new key.");
  if (previous.exists) {
    const existing = { record: previous, run: runSchema.parse(previous.value) };
    checkRepeatedWake(existing.run, promptHash, request);
    return admitSavedRun(ctx, existing);
  }
  if (trigger.kind === "scheduled") requireScheduledProfile(trigger.profileGeneration, profileGeneration(agent));
  await requireEnabledAgent(ctx, agent.id);
  await ensureAvailable(ctx, agent.activeRunId);
  const thread = request.threadId ? await replyThread(ctx, agent.id, agent.deviceId, request.threadId) : undefined;
  if (!thread) await requireExecutionWorkspace(ctx, agent);
  const asset = await stageMarkdown(ctx.storage, prompt);
  const receipt = createRunIntent(ctx.projectId, agent, thread, trigger, id, promptHash);
  if (request.attachments?.length) receipt.attachments = request.attachments;
  await requireDevice(ctx, agent);
  ctx.signal.throwIfAborted();
  try {
    await saveRecords(ctx.storage, [
      { recordId: record.recordId, expectedRevision: record.revision, set: { "/activeRunId": id } },
      { recordId: previous.recordId, expectedRevision: previous.revision, replace: receipt, asset },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const repeated = await loadRun(ctx.storage, id);
    if (!repeated) {
      const current = await loadAgent(ctx.storage, agent.id);
      if (current.agent.activeRunId && current.agent.activeRunId !== agent.activeRunId) {
        throw new AgentBusy("This agent already has an active request.");
      }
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

export async function openRunSession(ctx: ExtensionContextBase, run: AgentRun) {
  if (!run.sessionId) throw new Error("This run has no confirmed session.");
  const session = await ctx.sessions.get(run.sessionId);
  if (!session) throw new Error("This session is unavailable.");
  ctx.navigation.open({
    kind: "page",
    page: sessionBrowser.pages.session,
    resource: {
      type: "session",
      id: session.id,
      extensionId: "pstdio",
      projectId: ctx.projectId,
      label: session.title,
      device: session.device,
    },
  });
}
