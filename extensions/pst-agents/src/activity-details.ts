import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { activityHistory } from "./activity-history";
import { activityExcerpt, routineReport, visibleRoutineReply } from "./routine-reply";
import { isExpired, isTerminalRequest } from "./run-expiry";
import { isMatchingRunReceipt } from "./run-schema";
import { type AgentRun, type loadRun, loadTask, projectRunStatus } from "./runs";

async function readAnswerMessage(ctx: ExtensionContextBase, sessionId: string, messageId: string) {
  let cursor: string | undefined;
  let complete = true;
  // The host can return a continuation before it reaches the requested message.
  for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
    const page = await ctx.sessions.history.read({ sessionId, messageId, cursor, limit: 1, maxBytes: 16_384 });
    const message = page.items.find(
      (item) => item.messageId === messageId && item.role === "assistant" && item.excerpt.trim(),
    );
    if (message) return { message, complete: true, nextCursor: page.nextCursor };
    complete &&= page.coverage === "complete";
    if (page.items.length || !page.nextCursor) return { message: null, complete };
    cursor = page.nextCursor;
  }
  return { message: null, complete: false };
}

// A skipped checkpoint value may precede the answer. Follow its cursor to
// establish that no later reply was skipped before accepting the older text.
async function completeTail(ctx: ExtensionContextBase, sessionId: string, messageId: string, cursor?: string | null) {
  for (let pageIndex = 0; cursor && pageIndex < 8; pageIndex++) {
    const page = await ctx.sessions.history.read({ sessionId, messageId, cursor, limit: 1, maxBytes: 16_384 });
    if (page.coverage !== "complete") return false;
    if (page.items.length) return page.items[0]?.role === "user";
    cursor = page.nextCursor;
  }
  return !cursor;
}

// Callers outside Activity only read bounded, saved history.
export async function readAnswer(ctx: ExtensionContextBase, receipt: SessionSubmissionReceipt) {
  if (receipt.status !== "completed" || typeof ctx.sessions.history?.read !== "function") return null;
  let partial = false;
  for (const id of receipt.assistantMessageIds.slice(-16).reverse()) {
    const result = await readAnswerMessage(ctx, receipt.sessionId, id).catch(() => null);
    if (!result) return null;
    partial ||= !result.complete;
    const { message } = result;
    if (message && partial && !(await completeTail(ctx, receipt.sessionId, id, result.nextCursor).catch(() => false)))
      return null;
    if (message) return { text: message.excerpt, truncated: message.truncated, createdAt: message.createdAt };
  }
  return null;
}

type Conversation = Awaited<ReturnType<ExtensionContextBase["sessions"]["getConversation"]>>;
const reportBytes = 32 * 1024;
function joinAnswer(parts: string[], routine: boolean) {
  // Providers can split a JSON string across adjacent text parts.
  if (routine && parts.length > 1) {
    const joined = parts.join("");
    if (routineReport(activityExcerpt(joined, reportBytes))) return joined;
  }
  return parts.join("\n");
}

function indexConversation({ messages }: Conversation) {
  const assistant = new Map<string, number>();
  messages.forEach((message, index) => {
    if (message.role === "assistant") assistant.set(message.id, index);
  });
  return { messages, assistant };
}

function conversationAnswer(
  { messages, assistant }: ReturnType<typeof indexConversation>,
  receipt: SessionSubmissionReceipt,
  routine: boolean,
) {
  const indices: number[] = [];
  for (const id of receipt.assistantMessageIds) {
    const index = assistant.get(id);
    if (index === undefined) return undefined;
    indices.push(index);
  }
  for (const index of indices.sort((a, b) => b - a)) {
    const message = messages[index];
    let afterTool = message.parts.length;
    while (afterTool > 0 && message.parts[afterTool - 1]?.type !== "tool") afterTool--;
    const parts = message.parts
      .slice(afterTool)
      .filter((part) => part.type === "text")
      .map((part) => part.text);
    const text = joinAnswer(parts, routine);
    if (!text.trim()) {
      if (afterTool > 0) return null;
      continue;
    }
    return {
      ...activityExcerpt(text, routine ? reportBytes : undefined),
      ...(message.createdAt == null ? {} : { createdAt: message.createdAt }),
    };
  }
  return undefined;
}

// A cold or unavailable provider must not block other rows on the page.
async function activityConversation<T>(read: Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function confirmedReply(ctx: ExtensionContextBase, receipt: SessionSubmissionReceipt, routine: boolean) {
  if (receipt.status !== "completed" || receipt.exitCause !== "completed") return null;
  // The scheduled worker can wait for cold harness history without holding the Activity page.
  const conversation = await activityConversation(ctx.sessions.getConversation(receipt.sessionId), 15_000);
  return conversation ? conversationAnswer(indexConversation(conversation), receipt, routine) : undefined;
}

type Session = Awaited<ReturnType<ExtensionContextBase["sessions"]["get"]>>;
type Preview = NonNullable<AgentRun["routineReply"]>;

interface CachedReply {
  answer: Preview | null;
  confirmed: boolean;
  version: string;
  digest?: string;
}
const previews = new Map<string, CachedReply>();
const pending = new Map<string, Promise<Preview | null>>();

function previewIdentity(
  ctx: ExtensionContextBase,
  run: AgentRun,
  receipt: SessionSubmissionReceipt,
  session: Session | undefined,
) {
  if (!session?.updatedAt) return;
  const key = JSON.stringify([
    ctx.projectId,
    run.agentId,
    run.id,
    receipt.sessionId,
    receipt.requestId,
    receipt.assistantMessageIds,
  ]);
  const reply = session.changePositions?.reply;
  const version = JSON.stringify([session.updatedAt, session.changePositions, session.lastRequestEnded]);
  const digest = reply && receipt.assistantMessageIds.includes(reply.id) ? reply.textDigest : undefined;
  const saved = previews.get(key);
  // A later turn moves the session's last reply without editing this receipt.
  // Flattened history is provisional and must never prevent provider recovery.
  const unchanged = saved?.confirmed && reply ? !digest || digest === saved.digest : saved?.version === version;
  return { key, version, digest, saved: unchanged ? saved : undefined };
}

export function readActivityAnswers(ctx: ExtensionContextBase) {
  const history = activityHistory(ctx);
  const conversations = new Map<string, Promise<ReturnType<typeof indexConversation>>>();
  function readConversation(sessionId: string) {
    const reading =
      conversations.get(sessionId) ??
      Promise.resolve()
        .then(() => ctx.sessions.getConversation(sessionId))
        .then(indexConversation);
    conversations.set(sessionId, reading);
    return reading;
  }
  async function resolveReply(
    receipt: SessionSubmissionReceipt,
    run: AgentRun,
    identity: ReturnType<typeof previewIdentity>,
  ) {
    const routine = run.triggerKind === "routine";
    const conversation = await activityConversation(readConversation(receipt.sessionId), routine ? 4000 : 1500);
    const structured = conversation ? conversationAnswer(conversation, receipt, routine) : undefined;
    let answer = structured ?? null;
    if (routine && answer) answer = visibleRoutineReply(answer);
    if (structured === undefined && !routine && run.triggerKind !== "scheduled") {
      answer = identity?.saved?.answer ?? (await history(receipt).catch(() => null));
    }
    if (identity && (structured !== undefined || answer)) {
      const { key, version, digest } = identity;
      previews.set(key, { answer, version, digest, confirmed: structured !== undefined });
      if (previews.size > 256) previews.delete(previews.keys().next().value!);
    }
    return answer;
  }
  return async (receipt: SessionSubmissionReceipt, run: AgentRun, session: Session | undefined, defer = false) => {
    if (receipt.status !== "completed" || !receipt.assistantMessageIds.length) return null;
    const preview = run.triggerKind === "routine" ? run.routineReply : run.scheduledReply;
    if (preview) return preview;
    const identity = previewIdentity(ctx, run, receipt, session);
    if (identity?.saved?.confirmed) return identity.saved.answer;
    if (defer) return undefined;
    if (!identity) return resolveReply(receipt, run, identity);
    const key = JSON.stringify([identity.key, identity.version]);
    const reading =
      pending.get(key) ??
      resolveReply(receipt, run, identity).finally(() => {
        pending.delete(key);
      });
    pending.set(key, reading);
    return reading;
  };
}

async function readSessionActions(ctx: ExtensionContextBase, sessionId: string) {
  try {
    const page = await ctx.sessions.listActivity(sessionId, { eventType: "extension.command", limit: 50 });
    return page.items.flatMap((event) => {
      const metadata = event.payloadJson.metadata;
      if (typeof metadata !== "object" || metadata === null || !("requestId" in metadata)) return [];
      if (typeof metadata.requestId !== "string" || !("kind" in metadata) || metadata.kind !== "planner.ticket-change")
        return [];
      return [{ id: event.id, requestId: metadata.requestId, summary: event.summary, createdAt: event.createdAt }];
    });
  } catch {
    return [];
  }
}

function savedAdmissionStatus(receipt: SessionSubmissionReceipt | null, run: AgentRun) {
  if (receipt) return receipt.status;
  if (run.status === "refused" || run.status === "abandoned") return run.status;
  if (run.triggerKind === "scheduled" && isTerminalRequest(run)) return run.requestStatus ?? run.status;
  return "receipt-unavailable";
}

export function readSessions(ctx: ExtensionContextBase) {
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof ctx.sessions.get>> | undefined>>();
  return (id: string) => {
    const session = pending.get(id) ?? ctx.sessions.get(id).catch(() => undefined);
    pending.set(id, session);
    return session;
  };
}
function deletedWakeStatus(run: AgentRun) {
  if (run.status === "abandoned" || run.status === "refused") return run.status;
  if (isTerminalRequest(run)) return run.requestStatus ?? run.status;
  return "refused";
}

export async function readTurnReceipt(ctx: ExtensionContextBase, run: AgentRun, readSession = readSessions(ctx)) {
  if (run.status === "abandoned" && !(run.triggerKind === "scheduled" && run.submissionStarted)) {
    return { receipt: null, status: run.status };
  }
  if (run.admissionKey) {
    try {
      const saved = await ctx.sessions.submissions.get({ key: run.admissionKey });
      const receipt = isMatchingRunReceipt(run, saved) ? saved : null;
      return { receipt, status: savedAdmissionStatus(receipt, run) };
    } catch (error) {
      if (run.triggerKind === "scheduled" && isExpired(error)) {
        return { receipt: null, status: deletedWakeStatus(run), sessionExpired: true };
      }
      return { receipt: null, status: savedAdmissionStatus(null, run) };
    }
  }
  const session = run.sessionId ? await readSession(run.sessionId) : null;
  return { receipt: null, status: session?.status ?? projectRunStatus(ctx.projectId, run.id, run.status) };
}

export async function readActivityTurn(
  ctx: ExtensionContextBase,
  run: AgentRun,
  readSession: ReturnType<typeof readSessions>,
) {
  const { receipt, status, sessionExpired } = await readTurnReceipt(ctx, run, readSession);
  const sessionId = sessionExpired ? null : (receipt?.sessionId ?? run.sessionId);
  const session = sessionId ? await readSession(sessionId) : null;
  if (run.triggerKind === "scheduled" && status === "receipt-unavailable" && sessionId && session === null) {
    return { receipt, status: "refused", sessionId: null, session: null, needsResolution: true };
  }
  const needsResolution = !sessionId && (status === "refused" || run.status === "uncertain");
  return { receipt, status, sessionId, session, needsResolution };
}

export async function taskText(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
  available: boolean,
) {
  if (saved.run.triggerKind === "learning") return "";
  return loadTask(ctx.storage, saved).catch(() =>
    available ? "Original task unavailable. Open the session to read its history." : "Original task unavailable.",
  );
}

export function activityActions(ctx: ExtensionContextBase) {
  const sessionActions = new Map<string, ReturnType<typeof readSessionActions>>();
  return (id: string, automated: boolean) => {
    if (automated) return [];
    const existing = sessionActions.get(id);
    if (existing) return existing;
    const reading = readSessionActions(ctx, id);
    sessionActions.set(id, reading);
    return reading;
  };
}

export function savedAnswer(run: AgentRun, sessionAvailable: boolean, receipt: SessionSubmissionReceipt | null) {
  if (!sessionAvailable || receipt) return null;
  if (run.triggerKind === "routine") return run.routineReply ?? null;
  if (run.triggerKind === "scheduled") return run.scheduledReply ?? null;
  return null;
}
