import type { CommandContext } from "@pstdio/sdk/extensions";
import type { Agent } from "./profiles";
import { matchesRoutineSession } from "./routine-store";
import { type AgentRun, loadRun } from "./runs";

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
