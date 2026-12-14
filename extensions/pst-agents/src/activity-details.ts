import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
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
export function activityExcerpt(text: string, limit = 4096) {
  const bytes = new TextEncoder().encode(text.slice(0, limit + 1));
  return {
    text: new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }),
    truncated: bytes.length > limit,
  };
}

function conversationAnswer({ messages }: Conversation, receipt: SessionSubmissionReceipt, limit?: number) {
  const ids = new Set(receipt.assistantMessageIds);
  const covered = new Set(messages.filter((message) => message.role === "assistant").map((message) => message.id));
  if (receipt.assistantMessageIds.some((id) => !covered.has(id))) return undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role !== "assistant" || !ids.has(message.id)) continue;
    let afterTool = message.parts.length;
    while (afterTool > 0 && message.parts[afterTool - 1]?.type !== "tool") afterTool--;
    const text = message.parts
      .slice(afterTool)
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    if (!text.trim()) {
      if (afterTool > 0) return null;
      continue;
    }
    return { ...activityExcerpt(text, limit), createdAt: message.createdAt };
  }
  return undefined;
}

// A cold or unavailable provider must not block other rows on the page.
async function activityConversation(ctx: ExtensionContextBase, sessionId: string, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      ctx.sessions.getConversation(sessionId),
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

export async function confirmedReply(ctx: ExtensionContextBase, receipt: SessionSubmissionReceipt) {
  if (receipt.status !== "completed" || receipt.exitCause !== "completed") return null;
  // The scheduled worker can wait for cold harness history without holding the Activity page.
  const conversation = await activityConversation(ctx, receipt.sessionId, 15_000);
  return conversation ? conversationAnswer(conversation, receipt, reportBytes) : undefined;
}

const activityLimits = (routine: boolean) =>
  routine ? { timeoutMs: 4000, bytes: reportBytes } : { timeoutMs: 1500, bytes: 4096 };

export function readActivityAnswers(ctx: ExtensionContextBase) {
  // History flattens text across tool calls. Only the structured conversation
  // distinguishes a reply from progress followed by a tool and no reply.
  const conversations = new Map<string, Promise<Conversation | null>>();
  return async (receipt: SessionSubmissionReceipt, routine = false) => {
    if (receipt.status !== "completed" || !receipt.assistantMessageIds.length) return null;
    if (typeof ctx.sessions.getConversation === "function") {
      const { sessionId } = receipt;
      const limits = activityLimits(routine);
      const pending = conversations.get(sessionId) ?? activityConversation(ctx, sessionId, limits.timeoutMs);
      conversations.set(sessionId, pending);
      const conversation = await pending;
      const answer = conversation ? conversationAnswer(conversation, receipt, limits.bytes) : undefined;
      if (answer !== undefined) return answer;
    }
    // Flattened history can mix progress with a private routing field.
    return routine ? null : readAnswer(ctx, receipt);
  };
}

export async function readSessionActions(ctx: ExtensionContextBase, sessionId: string) {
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

const savedAdmissionStatus = (receipt: SessionSubmissionReceipt | null, status: string) =>
  receipt?.status ?? (status === "refused" ? "refused" : "receipt-unavailable");

export function readSessions(ctx: ExtensionContextBase) {
  const pending = new Map<string, ReturnType<typeof ctx.sessions.get>>();
  return (id: string) => {
    const session = pending.get(id) ?? ctx.sessions.get(id).catch(() => null);
    pending.set(id, session);
    return session;
  };
}
export async function readTurnReceipt(ctx: ExtensionContextBase, run: AgentRun, readSession = readSessions(ctx)) {
  if (run.admissionKey) {
    const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey }).catch(() => null);
    return { receipt, status: savedAdmissionStatus(receipt, run.status) };
  }
  const session = run.sessionId ? await readSession(run.sessionId) : null;
  return { receipt: null, status: session?.status ?? projectRunStatus(ctx.projectId, run.id, run.status) };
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
