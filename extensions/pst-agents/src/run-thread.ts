import type { CommandContext, ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { type Agent, loadAgent } from "./profiles";
import { matchesRoutineSession } from "./routine-store";
import { hasFinishedScheduledSession, isTerminalRequest } from "./run-expiry";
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
  if (run.triggerKind === "manual") {
    if (run.targetSessionId && run.targetSessionId !== thread.sessionId) throw unavailableThread();
    await checkNewerReplies(ctx, agent.activeRunId, run, thread);
  }
  return thread.target;
}

// A different conversation can be at the head while a newer reply to
// this thread is still waiting behind it. Stop at our own saved intent.
async function checkNewerReplies(ctx: CommandContext, head: string | null, run: AgentRun, thread: AgentRun) {
  if (!head) throw unavailableThread();
  const visited = new Set<string>();
  let id: string | undefined = head;
  while (id && id !== run.id && id !== run.previousRunId) {
    if (visited.has(id)) throw unavailableThread();
    visited.add(id);
    const saved: AgentRun | undefined = (await loadRun(ctx.storage, id))?.run;
    if (!saved) throw unavailableThread();
    const finished = isTerminalRequest(saved) || saved.status === "abandoned" || saved.status === "refused";
    if (!finished && matchesThread(saved, thread)) throw unavailableThread();
    id = saved.previousRunId;
  }
}

export function matchesThread(run: AgentRun, thread?: AgentRun) {
  if (!thread || (run.threadId ?? run.id) !== thread.id) return false;
  const sessionId = run.sessionId ?? run.targetSessionId;
  return sessionId ? sessionId === thread.sessionId : run.id === thread.id;
}

export class AgentBusy extends Error {}
// Waiting does not help: a person must resolve the earlier run first.
export class UnresolvedRun extends AgentBusy {}
export class PendingReply extends Error {}

export async function checkCompetingRun(ctx: CommandContext, agent: Agent, manual: boolean) {
  const current = await loadAgent(ctx.storage, agent.id);
  if (!current.agent.activeRunId || current.agent.activeRunId === agent.activeRunId) return;
  // A person's message waits for the other admission and then starts beside it.
  if (manual) throw new PendingReply();
  throw new AgentBusy("This agent already has an active request.");
}

const activeStatuses = new Set(["queued", "in_progress", "awaiting_input"]);

function admissionBusy(active: AgentRun, receipt?: SessionSubmissionReceipt) {
  // After the grace period an unconfirmed admission needs a person, not another wait.
  if (!receipt && active.status === "uncertain" && needsResolution(active)) {
    return new UnresolvedRun("Review and resolve the uncertain run before waking again.");
  }
  return new AgentBusy("This agent already has an active request.");
}

export async function checkActiveRun(
  ctx: ExtensionContextBase,
  active: AgentRun,
  receipt?: SessionSubmissionReceipt,
  thread?: AgentRun,
) {
  const sameThread = matchesThread(active, thread);
  if (sameThread && active.status === "uncertain" && active.targetSessionId) checkPendingReply(active);
  if (active.admissionKey) {
    if (!receipt && (await hasFinishedScheduledSession(ctx, active))) return;
    if (sameThread && receipt) return active;
    throw admissionBusy(active, receipt);
  }
  if (active.status === "uncertain")
    throw new UnresolvedRun("Review and resolve the uncertain run before waking again.");
  if (active.status === "submitting") throw new AgentBusy("This agent is starting a session.");
  if (active.status === "submitted" && active.sessionId) {
    const session = await ctx.sessions.get(active.sessionId);
    if (sameThread) return active;
    if (session && activeStatuses.has(session.status)) throw new AgentBusy("This agent already has an active session.");
  }
}

const unconfirmed = "Acceptance is unconfirmed. Review this reply or retry it.";
const admissionGraceMs = 30_000;

const needsResolution = (run: AgentRun) => !!run.reason || Date.now() - Date.parse(run.createdAt) >= admissionGraceMs;

export function checkPendingReply(run: AgentRun) {
  // A worker that exits abruptly cannot mark its intent. After the grace period
  // require explicit recovery with the original key, never a new submission.
  if (needsResolution(run)) {
    const message = run.targetSessionId
      ? unconfirmed
      : "Check the unconfirmed task in Supervisor Activity before sending another message.";
    throw new Error(run.reason ?? message);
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
