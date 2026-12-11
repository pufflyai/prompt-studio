import { sessionLogger } from "../../lib/logger";
import type { SessionsRouteDeps } from "./deps";
import { getSessionHarness } from "./get-session-harness";
import { checkpointConversation } from "./session-checkpoint";
import type { ActiveSession } from "./session-store";
import { reattachAgentSession } from "./spawn-agent";

type Deps = Pick<
  SessionsRouteDeps,
  | "sessionService"
  | "harnessRegistry"
  | "eventBus"
  | "fileService"
  | "sessionQueueEntriesService"
  | "workspaceSessionService"
>;

const removeDispatchStartedEntriesForSession = async (deps: Deps, sessionId: string) => {
  const entries = await deps.sessionQueueEntriesService.listDispatchStarted();
  for (const entry of entries) {
    if (entry.session_id === sessionId && !entry.sender_json)
      await deps.sessionQueueEntriesService.remove(entry.queue_position);
  }
};

const getDispatchStartedEntryForSession = async (deps: Deps, session: OrphanedSession) => {
  const entries = await deps.sessionQueueEntriesService.listDispatchStarted();
  return entries.find(
    (entry) =>
      entry.session_id === session.id &&
      (!entry.sender_json || entry.sender_json.runStartedAt === session.last_request_started),
  );
};

type OrphanedSession = Awaited<ReturnType<Deps["sessionService"]["listActive"]>>[number];

class RetryableSessionReattachError extends Error {
  readonly retryable = true;

  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

const isRetryableReattachError = (error: unknown) =>
  typeof error === "object" && error !== null && "retryable" in error && error.retryable === true;

const waitForReattachRetry = (delayMs: number, signal?: AbortSignal) =>
  new Promise<boolean>((resolve) => {
    const finish = (shouldRetry: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(shouldRetry);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(true), delayMs);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });

const settleFailedReattach = async (deps: Deps, id: string, owner: ActiveSession | null) => {
  if (!owner || deps.sessionService.store.get(id) !== owner) return;
  const saved = await checkpointConversation(id, owner, deps)
    .then(() => true)
    .catch(() => false);
  if (saved) deps.sessionService.store.remove(id, owner);
};

const reattachOrphanedSession = async (deps: Deps, session: OrphanedSession, signal?: AbortSignal) => {
  let retryDelayMs = 250;
  while (!signal?.aborted) {
    let owner: ActiveSession | null = null;
    try {
      const dispatchEntry = await getDispatchStartedEntryForSession(deps, session).catch((error) => {
        throw new RetryableSessionReattachError(error);
      });
      const current = await deps.sessionService.get(session.id);
      if (
        !current ||
        current.status !== session.status ||
        current.last_request_started !== session.last_request_started ||
        deps.sessionService.store.get(session.id)
      )
        return;
      const starting = reattachAgentSession(
        {
          onInitialized: (entry) => {
            owner = entry;
          },
          sessionId: session.id,
          projectId: session.project_id ?? undefined,
          agentSessionId: session.agent_session_id!,
          agentId: session.agent!,
          cwd: session.cwd ?? undefined,
          submittedAttachmentFileIds: dispatchEntry?.attachments_json?.map((attachment) => attachment.file_id),
          submittedQueuePosition: dispatchEntry?.queue_position,
          sender: dispatchEntry?.sender_json ?? undefined,
          prompt: dispatchEntry?.sender_json ? dispatchEntry.prompt : undefined,
          signal,
        },
        deps,
      );
      await starting;
      return;
    } catch (error) {
      await settleFailedReattach(deps, session.id, owner);
      if (signal?.aborted) return;
      if (!isRetryableReattachError(error)) throw error;
      sessionLogger.warn(
        { err: error, event: "session.reattach.failed", retry_delay_ms: retryDelayMs, session_id: session.id },
        "Failed to reattach orphaned session; retrying",
      );
      if (!(await waitForReattachRetry(retryDelayMs, signal))) return;
      retryDelayMs = Math.min(retryDelayMs * 2, 30_000);
    }
  }
};

const resolveOrphanedSession = async (deps: Deps, session: OrphanedSession, signal?: AbortSignal) => {
  if (signal?.aborted || deps.sessionService.store.get(session.id)) return;

  const harness = await getSessionHarness(deps.harnessRegistry, session);
  const canReattach =
    harness?.supportsReattach &&
    (await harness.capabilities({ projectId: session.project_id ?? undefined })).includes("SessionReattach") &&
    session.agent_session_id;
  if (signal?.aborted || deps.sessionService.store.get(session.id)) return;

  if (!canReattach) {
    await deps.sessionService.transitionStatus(session.id, "disconnected", {
      expectedOwner: null,
      expectedLastRequestStarted: session.last_request_started,
      ...(session.status ? { expectedStatus: session.status } : {}),
    });
    return;
  }

  try {
    await reattachOrphanedSession(deps, session, signal);
  } catch (err) {
    sessionLogger.warn(
      { err, event: "session.reattach.permanent_failure", session_id: session.id },
      "Failed to reattach orphaned session permanently; marking it disconnected",
    );
    const owner = deps.sessionService.store.get(session.id);
    const settled = await deps.sessionService.transitionStatus(session.id, "disconnected", {
      expectedOwner: null,
      expectedLastRequestStarted: session.last_request_started,
      ...(session.status ? { expectedStatus: session.status } : {}),
    });
    if (settled && !owner) await removeDispatchStartedEntriesForSession(deps, session.id);
  }
};

// Every active session had a live process before the restart, including one that was waiting
// on a question, so the sweep covers both.
export const prepareOrphanedSessionRecovery = async (deps: Deps) => {
  const staleSessions = new Map(
    (await deps.sessionService.listActive()).map((session) => [session.id, session.last_request_started]),
  );
  return async (signal?: AbortSignal) => {
    const active = (await deps.sessionService.listActive()).filter(
      (session) => staleSessions.has(session.id) && staleSessions.get(session.id) === session.last_request_started,
    );
    await Promise.all(active.map((session) => resolveOrphanedSession(deps, session, signal)));
  };
};

export const resolveOrphanedSessions = async (deps: Deps, signal?: AbortSignal) => {
  const recover = await prepareOrphanedSessionRecovery(deps);
  await recover(signal);
};
