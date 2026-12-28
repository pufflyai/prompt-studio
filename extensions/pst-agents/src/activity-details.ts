import { type ExtensionContextBase, type SessionSubmissionReceipt, splitHistoryTurns } from "@pstdio/sdk/extensions";
import type { Preview } from "./activity-cache";
import {
  checkpointReader,
  previewIdentity,
  provisionalReply,
  savedPreview,
  sharePreview,
  storePreview,
} from "./activity-cache";
import { activityHistory } from "./activity-history";
import { activityExcerpt, lastText, openingOf } from "./routine-reply";
import { isExpired, isTerminalRequest } from "./run-expiry";
import { isMatchingRunReceipt } from "./run-schema";
import { type AgentRun, type loadRun, loadTask, projectRunStatus } from "./runs";

type Conversation = Awaited<ReturnType<ExtensionContextBase["sessions"]["getConversation"]>>;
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
  limit?: number,
) {
  if (!receipt.assistantMessageIds.length) return undefined;
  const indices: number[] = [];
  for (const id of receipt.assistantMessageIds) {
    const index = assistant.get(id);
    if (index === undefined) return undefined;
    indices.push(index);
  }
  const turn: Conversation["messages"] = [];
  for (const index of indices.sort((a, b) => a - b)) {
    turn.push(messages[index]);
    // A standalone tool result belongs to the preceding assistant step.
    for (let i = index + 1; i < messages.length; i++) {
      const message = messages[i];
      if (message.role === "assistant" || message.role === "user") break;
      if (message.role === "tool") turn.push(message);
    }
  }
  return finalAnswer(turn.reverse(), limit);
}

// The host appends waiting prompts to the transcript. Only a delivered prompt
// starts a new turn and completes the previous one.
export function conversationTurns(
  messages: Conversation["messages"],
  session: Pick<Conversation["session"], "id" | "status">,
) {
  const prefix = `queued-prompt-${session.id}-`;
  const turns = splitHistoryTurns(messages);
  const started = turns.filter(([user]) => !user.id.startsWith(prefix));
  const active = session.status === "queued" && turns.length > started.length ? undefined : started.at(-1);
  const delivered = new Set(started.map(([user]) => user.sender?.requestId ?? user.harnessRequestId));
  return turns.flatMap<{
    turn: Conversation["messages"];
    status: Conversation["session"]["status"];
    queuedId?: string;
  }>((turn) => {
    const [user] = turn;
    if (user.role !== "user" || user.sender?.type === "session") return [];
    if (!user.id.startsWith(prefix))
      return [
        {
          turn,
          status: turn === active ? session.status : "completed",
        },
      ];
    const queuedId = user.sender?.requestId ?? `${session.id}:${user.id.slice(prefix.length)}`;
    return delivered.has(queuedId) ? [] : [{ turn, status: "queued", queuedId }];
  });
}

// Native history recovery can replace message IDs while retaining the host request ID.
function recoveredAnswer(
  { messages }: Pick<Conversation, "messages">,
  requestId: string,
  assistantMessageIds: string[] = [],
  limit?: number,
) {
  const turn = splitHistoryTurns(messages).find(
    ([message]) => message.role === "user" && (message.sender?.requestId ?? message.harnessRequestId) === requestId,
  );
  if (!turn) return null;
  // A partial receipt prefix may only contain progress. Wait for the final message.
  const last = turn.filter((message) => message.role === "assistant").at(-1);
  if (!last || assistantMessageIds.slice(0, -1).includes(last.id)) return null;
  return finalAnswer(turn.reverse(), limit) ?? null;
}

export function finalAnswer(newestFirst: Conversation["messages"], limit?: number) {
  for (const message of newestFirst) {
    if (message.role === "tool") return null;
    if (message.role !== "assistant") continue;
    let afterTool = message.parts.length;
    while (afterTool > 0 && message.parts[afterTool - 1]?.type !== "tool") afterTool--;
    const text = lastText(message.parts.slice(afterTool));
    if (!text.trim()) {
      if (afterTool > 0) return null;
      continue;
    }
    return {
      ...activityExcerpt(text, limit),
      opening: openingOf([...newestFirst].reverse(), text, limit),
      ...(message.createdAt == null ? {} : { createdAt: message.createdAt }),
    };
  }
  return undefined;
}

// A cold or unavailable provider must not block other rows on the page.
export async function activityConversation<T>(read: Promise<T>, timeoutMs: number) {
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

export async function confirmedReply(ctx: ExtensionContextBase, receipt: SessionSubmissionReceipt) {
  if (receipt.status !== "completed" || receipt.exitCause !== "completed") return null;
  // The scheduled worker can wait for cold harness history without holding the Activity page.
  const conversation = await activityConversation(ctx.sessions.getConversation(receipt.sessionId), 15_000);
  if (!conversation) return;
  const answer = conversationAnswer(indexConversation(conversation), receipt);
  if (answer === undefined) return;
  const opening = answer?.opening ?? (!answer ? requestOpening(conversation.messages, receipt) : undefined);
  if (!answer) return { opening, answer: null };
  const { opening: _opening, ...preview } = answer;
  return { opening, answer: preview };
}

type Session = Awaited<ReturnType<ExtensionContextBase["sessions"]["get"]>>;
const inFlight = new Map<string, Promise<ReturnType<typeof indexConversation> | null>>();

export function readActivityAnswers(ctx: ExtensionContextBase) {
  const history = activityHistory(ctx);
  const check = checkpointReader(ctx);
  const conversations = new Map<string, Promise<ReturnType<typeof indexConversation> | null>>();
  function readConversation(sessionId: string, version: string | undefined, routine: boolean) {
    const key = JSON.stringify([ctx.projectId, sessionId, version, routine]);
    const existing = conversations.get(key) ?? inFlight.get(key);
    if (existing) return existing;
    const source = Promise.resolve()
      .then(() => ctx.sessions.getConversation(sessionId))
      .then(indexConversation);
    const reading = activityConversation(source, routine ? 4000 : 1500).finally(() => {
      inFlight.delete(key);
    });
    conversations.set(key, reading);
    if (version) inFlight.set(key, reading);
    return reading;
  }
  async function resolveReply(
    receipt: SessionSubmissionReceipt,
    run: AgentRun,
    identity: ReturnType<typeof previewIdentity>,
  ) {
    const routine = run.triggerKind === "routine";
    const conversation = await readConversation(receipt.sessionId, identity?.version, routine);
    const structured = conversation ? conversationAnswer(conversation, receipt) : undefined;
    let answer: Preview | null = structured ?? null;

    if (structured === undefined && conversation && run.triggerKind === "manual") {
      answer = recoveredAnswer(conversation, receipt.requestId, receipt.assistantMessageIds);
    }
    if (
      structured === undefined &&
      !answer &&
      receipt.assistantMessageIds.length &&
      !routine &&
      run.triggerKind !== "scheduled"
    ) {
      answer = provisionalReply(identity) ?? (await history(receipt).catch(() => null));
    }
    if (identity && (structured !== undefined || answer)) {
      const checkpoint = structured !== undefined ? await check(receipt.sessionId) : null;
      storePreview(identity, answer, structured !== undefined, checkpoint?.cursor);
    }
    return answer;
  }
  async function withoutReceipt(run: AgentRun, session: Session | undefined, defer: boolean) {
    if (!session) return null;
    if (run.triggerKind === "routine") return (run.routineReply as Preview | undefined) ?? null;
    if (run.triggerKind === "scheduled") return (run.scheduledReply as Preview | undefined) ?? null;
    if (!run.requestId || !run.sessionId || run.triggerKind !== "manual") return null;
    if (defer) return undefined;
    const conversation = await readConversation(run.sessionId, session.updatedAt, false);
    if (!conversation) return null;
    const turns = conversationTurns(conversation.messages, { id: run.sessionId, status: session.status });
    const completed = turns.find(
      ({ turn: [user], status }) =>
        status === "completed" && (user.sender?.requestId ?? user.harnessRequestId) === run.requestId,
    );
    return completed ? (finalAnswer(completed.turn.reverse()) ?? null) : null;
  }
  async function readOpening(
    receipt: SessionSubmissionReceipt | null,
    session: Session | undefined,
    answer: Preview | null | undefined,
  ) {
    if (answer) return answer.opening;
    if (!receipt || answer === undefined || ["accepted", "queued"].includes(receipt.status)) return;
    const conversation = await readConversation(receipt.sessionId, session?.updatedAt, false);
    return conversation ? requestOpening(conversation.messages, receipt) : undefined;
  }
  async function read(
    receipt: SessionSubmissionReceipt | null,
    run: AgentRun,
    session: Session | undefined,
    defer = false,
  ) {
    if (!receipt) return withoutReceipt(run, session, defer);
    if (receipt.status !== "completed") return null;
    if (!receipt.assistantMessageIds.length && run.triggerKind !== "manual") return null;
    const preview = run.triggerKind === "routine" ? run.routineReply : run.scheduledReply;
    if (preview) return preview as Preview;
    const identity = previewIdentity(ctx, run, receipt, session);
    // Recheck provisional excerpts on a later refresh after the provider has had time to recover.
    const cached = identity && (await savedPreview(identity, check));
    if (cached && (cached.confirmed || Date.now() < cached.retryAt)) return cached.answer;
    if (defer) return undefined;
    if (!identity) return resolveReply(receipt, run, identity);
    return sharePreview(identity, () => resolveReply(receipt, run, identity));
  }
  return Object.assign(read, { readOpening });
}

export async function readSessionActions(ctx: ExtensionContextBase, sessionId: string) {
  try {
    const page = await ctx.sessions.listActivity(sessionId, { eventType: "extension.command", limit: 50 });
    return page.items.flatMap((event) => {
      const metadata = event.payloadJson.metadata;
      if (
        !metadata ||
        typeof metadata !== "object" ||
        !("kind" in metadata) ||
        metadata.kind !== "planner.ticket-change"
      )
        return [];
      const related = event.payloadJson.related;
      const ticket =
        Array.isArray(related) &&
        related.find(
          (ref) =>
            ref?.type === "ticket" &&
            ref.extensionId === "pstdio.planner" &&
            ref.projectId === ctx.projectId &&
            typeof ref.id === "string",
        );
      const href = ticket
        ? `pst://extension-resource/ticket/${encodeURIComponent(ticket.id)}?extensionId=pstdio.planner&projectId=${encodeURIComponent(ctx.projectId)}`
        : undefined;
      return [{ id: event.id, summary: event.summary, createdAt: event.createdAt, href }];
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

/** The whole message behind an Activity excerpt. Null when the run wrote none, undefined when that is not certain. */
export async function readFullReply(
  ctx: ExtensionContextBase,
  run: AgentRun,
  part: "opening" | "answer",
  limit: number,
) {
  const { receipt, sessionId } = await readActivityTurn(ctx, run, readSessions(ctx));
  const conversation = sessionId && (await activityConversation(ctx.sessions.getConversation(sessionId), 15_000));
  if (!conversation) return;
  const requestId = receipt?.requestId ?? run.requestId;
  const history = indexConversation(conversation);
  const answer =
    (receipt && conversationAnswer(history, receipt, limit)) ||
    (requestId ? recoveredAnswer(conversation, requestId, receipt?.assistantMessageIds, limit) : null);
  // History can lose or rename messages. Only finding all of the run's messages proves that none is a reply.
  const wroteNone =
    receipt?.status === "completed" && receipt.assistantMessageIds.every((id) => history.assistant.has(id));
  const missing = wroteNone ? null : undefined;
  if (part === "answer") return answer || missing;
  return answer?.opening ?? (receipt && requestOpening(conversation.messages, receipt, limit)) ?? missing;
}

function requestOpening(messages: Conversation["messages"], receipt: SessionSubmissionReceipt, limit?: number) {
  const turn = splitHistoryTurns(messages).find(
    ([user]) => (user.sender?.requestId ?? user.harnessRequestId) === receipt.requestId,
  );
  if (turn) return openingOf(turn, undefined, limit);
  const ids = new Set(receipt.assistantMessageIds);
  return openingOf(
    messages.filter((message) => ids.has(message.id)),
    undefined,
    limit,
  );
}
