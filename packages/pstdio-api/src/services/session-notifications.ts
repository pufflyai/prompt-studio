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
    if (seen.has(requestId) || !pending()) return;
    seen.add(requestId);
    timers.set(owner, seen);
    const change = { agent: label(session), id: crypto.randomUUID(), projectId, sessionId, kind };
    emit({ ...change, phase: "start" });
    const confirm = async () => {
      if (!pending()) return;
      const current = await deps.sessionsDb.get(sessionId);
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
  const terminal = async (session: Session, idleTurn?: ActiveSession["idleTurn"]) => {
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
    const id = turnId(owner, sessionId, started);
    if (owner && previous.get(owner) === id) return;
    if (owner) previous.set(owner, id);
    emit({
      agent: label(session),
      id,
      projectId,
      sessionId,
      kind: status === "completed" ? "success" : "failure",
    });
  };
  const idle = async (session: Session, entry: ActiveSession) => {
    if (!entry.idleTurn || store.get(session.id) !== entry || !active(session)) return;
    const reply = entry.conversation && latestReply(entry.conversation.getMessages());
    const status = entry.idleTurn.outcome ?? "completed";
    if (status === "completed" && (!reply || sameReply(reply, entry.initialReply))) return;
    await terminal({ ...session, status }, entry.idleTurn).catch(() => undefined);
  };
  return { request, terminal, idle };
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
