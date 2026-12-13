import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { type AgentRun, type loadRun, loadTask, projectRunStatus } from "./runs";

async function readAnswerMessage(ctx: ExtensionContextBase, sessionId: string, messageId: string) {
  let cursor: string | undefined;
  // The host can return a continuation before it reaches the requested message.
  for (let pageIndex = 0; pageIndex < 8; pageIndex++) {
    const page = await ctx.sessions.history.read({ sessionId, messageId, cursor, limit: 1, maxBytes: 16_384 });
    const message = page.items.find(
      (item) => item.messageId === messageId && item.role === "assistant" && item.excerpt.trim(),
    );
    if (message) return { message, complete: true };
    if (page.items.length || !page.nextCursor) return { message: null, complete: page.coverage === "complete" };
    cursor = page.nextCursor;
  }
  return { message: null, complete: false };
}

export async function readAnswer(ctx: ExtensionContextBase, receipt: SessionSubmissionReceipt) {
  if (receipt.status !== "completed") return null;
  try {
    for (const id of receipt.assistantMessageIds.slice(-16).reverse()) {
      const { message, complete } = await readAnswerMessage(ctx, receipt.sessionId, id);
      if (message) return { text: message.excerpt, truncated: message.truncated, createdAt: message.createdAt };
      if (!complete) return null;
    }
  } catch {
    // The session remains available to open if its history is temporarily unavailable.
  }
  return null;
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
