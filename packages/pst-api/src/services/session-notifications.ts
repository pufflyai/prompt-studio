import { type DesktopSignal, desktopSignalTable } from "pstdio-api-contracts";
import { latestReply, sameReply } from "../features/sessions/session-messages";
import type { ActiveSession, createSessionStore } from "../features/sessions/session-store";
import type { SessionServiceDeps } from "./session-service";

type Session = NonNullable<Awaited<ReturnType<SessionServiceDeps["sessionsDb"]["get"]>>>;
const label = (session: Session) => {
  if (session.agent === "codex" || session.agent === "pstdio.harness-codex.harness.codex") return "Codex" as const;
  if (
    session.agent === "claude" ||
    session.agent === "claude-code" ||
    session.agent === "pstdio.harness-claude-code.harness.claude-code"
  )
    return "Claude" as const;
  return undefined;
};
const active = (session: Session) =>
  !session.archived && (session.status === "in_progress" || session.status === "awaiting_input");

export const sessionNotifications = (
  deps: SessionServiceDeps,
  store: ReturnType<typeof createSessionStore>,
  delay = 5000,
) => {
  const emit = (signal: DesktopSignal) => deps.eventBus.emit(desktopSignalTable, "set", signal);
  const timers = new WeakMap<object, Set<string>>();
  const request = (session: Session, kind: "approval" | "question", requestId: string) => {
    const { id: sessionId, project_id: projectId } = session;
    const owner = store.get(sessionId);
    if (!projectId || !owner || !active(session)) return;
    const pending = () =>
      store.get(sessionId) === owner &&
      !owner.cancellationRequested &&
      (kind === "approval"
        ? owner.approvalService.pendingRequests().some((r) => r.id === requestId)
        : owner.questionService.hasPending(requestId));
    const seen = timers.get(owner) ?? new Set<string>();
    const requestKey = JSON.stringify([kind, requestId]);
    if (seen.has(requestKey) || !pending()) return;
    seen.add(requestKey);
    timers.set(owner, seen);
    const change = { agent: label(session), id: crypto.randomUUID(), projectId, sessionId, kind };
    emit({ ...change, phase: "start" });
    const confirm = async () => {
      if (!pending()) return;
      const current = await deps.sessionsDb.get(sessionId);
      if (kind === "question" && owner.approvalService.pendingRequests().some((r) => r.id === requestId)) return;
      if (current && current.project_id === projectId && active(current) && pending())
        emit({ ...change, phase: "confirm" });
    };
    const timer = setTimeout(() => {
      stop();
      void confirm().catch(() => undefined);
    }, delay);
    timer.unref();
    const stop = store.watchOwner(sessionId, (change) => {
      if (change !== "replaced") return;
      clearTimeout(timer);
      stop();
    });
  };
  const previous = new WeakMap<ActiveSession, string>();
  const duplicate = (owner: ActiveSession | null, id: string) => {
    if (!owner) return false;
    if (previous.get(owner) === id) return true;
    previous.set(owner, id);
    return false;
  };
  const terminal = async (session: Session, idleTurn?: ActiveSession["idleTurn"], failedTurnId?: string) => {
    const { id: sessionId, project_id: projectId, last_request_started: started, status } = session;
    if (!projectId || !started || session.archived || !["completed", "failed"].includes(status)) return;
    const owner = store.get(sessionId);
    if (owner?.cancellationRequested) return;
    if (
      status === "completed" &&
      (owner?.approvalService.hasPending() ||
        owner?.questionService.hasPending() ||
        (await deps.hasQueuedFollowUp?.(sessionId)))
    )
      return;
    if (store.get(sessionId) !== owner || (idleTurn && idleTurn !== owner?.idleTurn)) return;
    const id = failedTurnId ?? turnId(owner, sessionId, started);
    if (duplicate(owner, id)) return;
    emit({
      agent: label(session),
      id,
      projectId,
      sessionId,
      kind: status === "completed" ? "success" : "failure",
    });
  };
  // A provider can report idle just before publishing its normalized result.
  // Never infer success from partial text while the result is still in flight.
  const pendingResults = new WeakMap<ActiveSession, { started: string; turn: ActiveSession["idleTurn"]; id: string }>();
  store.watch((sessionId) => {
    const entry = store.get(sessionId);
    const pending = entry && pendingResults.get(entry);
    if (!entry || !pending) return;
    // Steering can mark the provider busy on either side of the result patch.
    // Bind that result to the original user message before the async session read.
    if (turnId(entry, sessionId, pending.started) !== pending.id) return void pendingResults.delete(entry);
    const status = resultStatus(entry);
    if (!status) return;
    pendingResults.delete(entry);
    void deps.sessionsDb
      .get(sessionId)
      .then((current) => {
        if (
          !current ||
          !active(current) ||
          store.get(sessionId) !== entry ||
          current.last_request_started !== pending.started
        )
          return;
        if (status === "failed") return terminal({ ...current, status }, undefined, pending.id);
        if (pending.turn === entry.idleTurn) return idle(current, entry);
      })
      .catch(() => undefined);
  });
  const idle = async (session: Session, entry: ActiveSession) => {
    if (!entry.idleTurn || store.get(session.id) !== entry || !active(session)) return;
    const reply = entry.conversation && latestReply(entry.conversation.getMessages());
    const status = resultStatus(entry) ?? (label(session) === "Claude" ? undefined : "completed");
    if (!status) {
      const started = session.last_request_started;
      if (started) pendingResults.set(entry, { started, turn: entry.idleTurn, id: turnId(entry, session.id, started) });
      return;
    }
    if (status === "completed" && (!reply || sameReply(reply, entry.initialReply))) return;
    await terminal({ ...session, status }, entry.idleTurn).catch(() => undefined);
  };
  return { request, terminal, idle };
};

// Claude's result has a token usage part even when the turn failed. Never
// read past text from a newer reply or the start of the current request.
const resultStatus = (entry: ActiveSession) => {
  const messages = entry.conversation?.getMessages() ?? [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role === "user" || message.role === "assistant") break;
    if (message.parts.some((part) => part.type === "token_usage"))
      return message.parts.some((part) => part.type === "error") ? "failed" : "completed";
  }
};

const turnId = (owner: ActiveSession | null, sessionId: string, started: string) => {
  const messages = owner?.conversation?.getMessages() ?? [];
  let userId: string | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      userId = messages[i]?.id;
      break;
    }
  }
  return JSON.stringify([sessionId, started, userId]);
};
