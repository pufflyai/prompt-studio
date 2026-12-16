import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Agent, loadAgent } from "./profiles";
import { matchesRoutineSession } from "./routine-store";
import { type AgentRun, loadRun } from "./run-schema";
import { saveRecords } from "./storage";

const replies = new Map<string, Promise<AgentRun>>();

// Serialize only admission. The host owns execution order after each receipt.
export async function submitInOrder(ctx: CommandContext, threadId: string | undefined, send: () => Promise<AgentRun>) {
  if (!threadId) return send();
  const key = JSON.stringify([ctx.projectId, threadId]);
  const prior = replies.get(key);
  const pending = prior ? prior.then(send, send) : send();
  replies.set(key, pending);
  try {
    return await pending;
  } finally {
    if (replies.get(key) === pending) replies.delete(key);
  }
}

function unavailableThread() {
  const error = new Error("This conversation is unavailable. Start a new thread.");
  error.name = "SessionCreateRefused";
  return error;
}

export async function replyThread(ctx: CommandContext, agentId: string, deviceId: string, id: string, routine = false) {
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
  if (routine && !matchesRoutineSession(thread, session)) throw unavailableThread();
  const expectedRun = {
    status: session.status,
    startedAt: session.lastRequestStarted,
    endedAt: session.lastRequestEnded,
  };
  const target = { kind: "existing" as const, sessionId, ...(routine ? { expectedRun } : {}) };
  return { ...thread, sessionId, target };
}

export async function replyTarget(ctx: CommandContext, agent: Agent, run: AgentRun, threadId: string) {
  const thread = await replyThread(ctx, run.agentId, agent.deviceId, threadId, run.triggerKind === "routine");
  if (
    run.triggerKind === "manual" &&
    (agent.activeRunId !== run.id || (run.targetSessionId && run.targetSessionId !== thread.sessionId))
  ) {
    throw unavailableThread();
  }
  return thread.target;
}

export function matchesThread(run: AgentRun, thread?: AgentRun) {
  if (!thread || (run.threadId ?? run.id) !== thread.id) return false;
  const sessionId = run.sessionId ?? run.targetSessionId;
  return sessionId ? sessionId === thread.sessionId : run.id === thread.id;
}

export class AgentBusy extends Error {}
export class PendingReply extends Error {}

export async function checkCompetingRun(ctx: CommandContext, agent: Agent, thread?: AgentRun) {
  const current = await loadAgent(ctx.storage, agent.id);
  if (
    thread &&
    current.agent.activeRunId === agent.activeRunId &&
    current.agent.queuedStopUntil !== agent.queuedStopUntil
  )
    throw new PendingReply();
  if (!current.agent.activeRunId || current.agent.activeRunId === agent.activeRunId) return;
  const winner = await loadRun(ctx.storage, current.agent.activeRunId);
  if (winner && matchesThread(winner.run, thread)) throw new PendingReply();
  throw new AgentBusy("This agent already has an active request.");
}

const unconfirmed = "Acceptance is unconfirmed. Review this reply or retry it.";
const admissionGraceMs = 30_000;

export function checkPendingReply(run: AgentRun) {
  // A worker that exits abruptly cannot mark its intent. After the grace period
  // require explicit recovery with the original key, never a new submission.
  if (run.reason || Date.now() - Date.parse(run.createdAt) >= admissionGraceMs) {
    throw new Error(run.reason ?? unconfirmed);
  }
  throw new PendingReply();
}

export async function markUnconfirmedReply(
  ctx: CommandContext,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
) {
  const { run, record } = saved;
  if (!run.targetSessionId || run.status !== "uncertain" || run.reason) return;
  await saveRecords(ctx.storage, [
    {
      recordId: record.recordId,
      expectedRevision: record.revision,
      set: { "/reason": unconfirmed },
    },
  ]);
}

function waitForAdmission(signal: AbortSignal, delay: number) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
}

// A different worker can publish an intent before its host receipt becomes visible.
// Re-read both records on contention. Never resubmit the other worker's prompt.
export async function retryReply(ctx: CommandContext, send: () => Promise<AgentRun>) {
  for (let delay = 10; ; delay = Math.min(500, delay * 2)) {
    ctx.signal.throwIfAborted();
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof PendingReply)) throw error;
      await waitForAdmission(ctx.signal, delay);
    }
  }
}
