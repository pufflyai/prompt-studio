import type { ResourceAnchor, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { createSessionsDBService } from "pstdio-db";
import type { createSqliteSessionsAppService } from "pstdio-db/sqlite";
import { createSessionStore } from "../features/sessions/session-store";
import type { EventBus } from "../features/sync/event-bus";
import { apiLogger } from "../lib/logger";
import { createWithChosenId } from "./creation-id";
import { publishCreatedResourceAnchors, publishResourceAnchorChanges } from "./resource-anchor-events";
import { sessionNotifications } from "./session-notifications";
import { removeSession } from "./session-removal";
import { releasesCapacity, type TransitionStatusOptions, writeSessionTransition } from "./session-status-transition";

export type SessionStatus =
  | "in_progress"
  | "awaiting_input"
  | "queued"
  | "completed"
  | "failed"
  | "cancelled"
  | "disconnected";

type SessionRecord = { id: string; project_id: string | null; status: string; original_session_id?: string | null };
type HookSessionRecord = { id: string; project_id: string; status: string; original_session_id?: string | null };

export type CapacityAvailableInput = { releasedSessionId?: string };

type SessionDatabase = ReturnType<typeof createSessionsDBService> | ReturnType<typeof createSqliteSessionsAppService>;

export type SessionServiceDeps<T extends SessionDatabase = SessionDatabase> = {
  sessionsDb: T;
  eventBus: EventBus;
  validateCreatedAnchors?: (source: ResourceRef & { projectId: string }, anchors: ResourceAnchor[]) => Promise<void>;
  onSessionStarted?: (session: HookSessionRecord) => void;
  onSessionStatusChanged?: (session: HookSessionRecord) => void;
  onSessionResumed?: (session: HookSessionRecord) => void;
  onCapacityAvailable?: (input: CapacityAvailableInput) => Promise<void>;
  hasQueuedFollowUp?: (id: string) => Promise<boolean>;
  /** A running session's turn ended while its run stays open, so queued follow-ups can go in. */
  onIdleTurn?: (sessionId: string) => Promise<void>;
};

type CreateSessionOptions = {
  emitStartedHook?: boolean;
};

type ResumeSessionOptions = {
  expectedRun?: { status: SessionStatus; startedAt: string | null; endedAt: string | null };
  emitResumedHook?: boolean;
  /** Refuse the resume unless the session still holds this status. */
  expectedStatus?: SessionStatus;
};

const sessionHook = (hook: ((session: HookSessionRecord) => void) | undefined) => (session: SessionRecord) => {
  if (!session.project_id) return;
  hook?.({
    id: session.id,
    project_id: session.project_id,
    status: session.status,
    original_session_id: session.original_session_id,
  });
};

const createSessionAnchorMethods = (
  raw: SessionServiceDeps["sessionsDb"],
  eventBus: EventBus,
  logNoOpSet: (op: string, id: string) => void,
) => ({
  addAnchors: async (id: string, anchors: Parameters<typeof raw.addAnchors>[1]) => {
    const result = await raw.addAnchors(id, anchors);
    const updated = result?.record;
    if (result) publishResourceAnchorChanges(eventBus, result.changes, "add");
    if (updated) eventBus.emit("sessions", "set", updated);
    else logNoOpSet("addAnchors", id);
    return updated;
  },
  removeAnchors: async (id: string, refs: Parameters<typeof raw.removeAnchors>[1]) => {
    const result = await raw.removeAnchors(id, refs);
    const updated = result?.record;
    if (result) publishResourceAnchorChanges(eventBus, result.changes, "remove");
    if (updated) eventBus.emit("sessions", "set", updated);
    else logNoOpSet("removeAnchors", id);
    return updated;
  },
});

const waitForStop = async (stop: Promise<void> | void, options?: { shutdownGraceMs: number }) => {
  if (stop && options) {
    // Only confirmed shutdown can hand an unresponsive harness to worker cleanup.
    // A late reply must not publish a cancellation after the database closes.
    const deadline = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => deadline.reject(new Error("Session did not stop before shutdown.")),
      options.shutdownGraceMs,
    );
    try {
      await Promise.race([stop, deadline.promise]);
    } finally {
      clearTimeout(timer);
    }
  } else await stop;
};

// Transition-seam contract: log when a DB write was a no-op so a missing sync
// event or hook fan-out is never invisible. The seam owns the trio of DB
// write, sync emit, and hook dispatch; a `null` return means none of the
// downstream side effects will run, and that fact must be observable.
const logNoOpSet = (op: string, id: string) =>
  apiLogger.warn(
    { event: "sync_emit_skipped", table: "sessions", op, id, reason: "no_row_updated" },
    "Sync emit skipped: no row updated",
  );

const validateCreationAnchors =
  (deps: SessionServiceDeps, input: { anchors?: ResourceAnchor[] }) =>
  (row: { id: string; project_id: string | null }) =>
    deps.validateCreatedAnchors?.(
      { type: "session", id: row.id, projectId: row.project_id!, extensionId: "pstdio" },
      input.anchors ?? [],
    ) ?? Promise.resolve();

export const createSessionService = <T extends SessionDatabase>(deps: SessionServiceDeps<T>) => {
  const raw = deps.sessionsDb;
  const store = createSessionStore({ onIdleTurn: deps.onIdleTurn });

  const alerts = sessionNotifications(deps, store);
  // --- reads ---
  const { get, list, listByStatus, listActive, listByAgentSession, countActive } = raw;

  // --- mutations (orchestrated) ---
  const cancel = async (id: string, options?: { shutdownGraceMs: number }) => {
    const expectedOwner = store.get(id);
    const existing = await raw.get(id);
    if (existing?.status === "queued") {
      const cancelled = await raw.cancelQueued(id);
      if (cancelled) {
        deps.eventBus.emit("sessions", "set", cancelled);
        if (cancelled.project_id) {
          deps.onSessionStatusChanged?.({
            id: cancelled.id,
            project_id: cancelled.project_id,
            status: cancelled.status,
            original_session_id: cancelled.original_session_id,
          });
        }
        return cancelled;
      }
      return null;
    }

    if (store.get(id) !== expectedOwner) return null;
    const entry = store.markCancellationRequested(id);
    await waitForStop(entry?.session?.stop(), options);

    const owner = store.get(id);
    if (owner && owner !== entry) return null;
    const updated = await transitionStatus(id, "cancelled", {
      expectedLastRequestStarted: existing?.last_request_started ?? null,
      exitCause: "user_stop",
      submissionOutputPending: entry?.submissionCheckpointPosition === undefined ? undefined : "pending",
    });
    if (updated) entry?.eventStore.push({ op: "replace", path: "/status", value: "cancelled" });

    return updated;
  };

  const emitStartedHook = sessionHook(deps.onSessionStarted);
  const emitResumedHook = sessionHook(deps.onSessionResumed);
  const emitStatusChanged = sessionHook(deps.onSessionStatusChanged);

  const create = async (input: Parameters<T["create"]>[0], options: CreateSessionOptions = {}) => {
    const session = await createWithChosenId(input.id, raw.get, () =>
      raw.create(input, validateCreationAnchors(deps, input)),
    );
    deps.eventBus.emit("sessions", "set", session);
    publishCreatedResourceAnchors(deps.eventBus, "session", session);
    if (options.emitStartedHook !== false) {
      emitStartedHook(session);
    }
    return session;
  };

  const createQueuedWithEntry = async (
    input: Parameters<T["createQueuedWithEntry"]>[0],
    options: CreateSessionOptions = {},
  ) => {
    const session = await createWithChosenId(input.id, raw.get, () =>
      raw.createQueuedWithEntry(input, validateCreationAnchors(deps, input)),
    );
    deps.eventBus.emit("sessions", "set", session);
    publishCreatedResourceAnchors(deps.eventBus, "session", session);
    if (options.emitStartedHook !== false) {
      emitStartedHook(session);
    }
    return session;
  };

  const queueExistingWithEntry = async (input: Parameters<T["queueExistingWithEntry"]>[0]) => {
    const { session, entry } = await raw.queueExistingWithEntry(input);
    if (!session) return { session: null, entry: null };

    deps.eventBus.emit("sessions", "set", session);
    emitStatusChanged(session);
    return { session, entry };
  };

  const insertEntryForActive = async (input: Parameters<T["insertEntryForActive"]>[0]) => {
    const entry = await raw.insertEntryForActive(input);
    if (entry) {
      await update(input.id, {});
      // Delivery also takes the scheduling lock held by this insertion.
      void deps.onIdleTurn?.(input.id);
    }
    return entry;
  };

  const claimQueuedForDispatch = async (id: string, queuePosition: number) => {
    const updated = await raw.claimQueuedForDispatch(id, queuePosition);
    if (!updated) return null;

    deps.eventBus.emit("sessions", "set", updated);
    emitStatusChanged(updated);
    return updated;
  };

  const recoverQueuedDispatchClaim = async (
    id: string,
    queuePosition: number,
    expectedLastRequestStarted: string | null,
    options: Pick<TransitionStatusOptions, "drainCapacity"> = {},
  ) => {
    const updated = await raw.recoverQueuedDispatchClaim(id, queuePosition, expectedLastRequestStarted);
    if (!updated) return null;

    deps.eventBus.emit("sessions", "set", updated);
    emitStatusChanged(updated);
    if (options.drainCapacity !== false) await deps.onCapacityAvailable?.({});
    return updated;
  };

  const requeueAfterTerminal = async (id: string) => {
    const updated = await raw.requeueAfterTerminal(id);
    if (!updated) return null;

    deps.eventBus.emit("sessions", "set", updated);
    emitStatusChanged(updated);
    return updated;
  };

  const update = async (id: string, input: Parameters<T["update"]>[1], request?: "approval" | "question") => {
    const owner = store.get(id);
    const updated = await raw.update(id, input);
    if (!updated) {
      logNoOpSet("update", id);
      return null;
    }
    deps.eventBus.emit("sessions", "set", updated);
    if (request && input.contentEvent?.kind === "input" && owner === store.get(id))
      alerts.request(updated, request, input.contentEvent.id);
    return updated;
  };

  const archive = async (id: string) => {
    // A queued session must keep a queue entry, so archiving queued work cancels it first.
    const existing = await raw.get(id);
    if (existing?.status === "queued") await cancel(id);

    const updated = await raw.archive(id);
    if (!updated) return null;

    deps.eventBus.emit("sessions", "set", updated);
    return updated;
  };

  const transitionStatus = async (id: string, status: SessionStatus, options: TransitionStatusOptions = {}) => {
    if (status === "queued") {
      throw new Error("Queued status is scheduler-owned and requires a queue entry");
    }

    const updated = await writeSessionTransition(deps, store, id, status, options);
    if (!updated) {
      logNoOpSet("transitionStatus", id);
      return null;
    }
    if (options.expectedOwner !== undefined && store.get(id) !== options.expectedOwner) return updated;

    deps.eventBus.emit("sessions", "set", updated);
    emitStatusChanged(updated);

    // Observe queued follow-ups before dispatch. Never delay receipt settlement behind an alert.
    const notification = options.agentOutcome ? alerts.terminal(updated).catch(() => undefined) : undefined;
    if (releasesCapacity(status) && options.drainCapacity !== false) {
      await deps.onCapacityAvailable?.({ releasedSessionId: id });
    }
    if (notification) await notification;
    return updated;
  };

  const resume = async (id: string, options: ResumeSessionOptions = {}) => {
    let guards: Parameters<typeof raw.updateStatus>[2];
    if (options.expectedRun)
      guards = {
        expectedStatus: options.expectedRun.status,
        expectedLastRequestStarted: options.expectedRun.startedAt,
        expectedLastRequestEnded: options.expectedRun.endedAt,
      };
    else if (options.expectedStatus) guards = { expectedStatus: options.expectedStatus };
    const updated = await raw.updateStatus(id, "in_progress", guards);
    if (!updated) {
      logNoOpSet("resume", id);
      return null;
    }

    deps.eventBus.emit("sessions", "set", updated);
    if (updated.project_id && options.emitResumedHook !== false) {
      emitResumedHook(updated);
    }
    return updated;
  };

  return {
    get,
    query: raw.query,
    list,
    listActive,
    listByStatus,
    listByAgentSession,
    countActive,
    create,
    importHistorical: async (input: Parameters<T["importHistorical"]>[0]) => {
      const result = await raw.importHistorical(input);
      if (result.created) deps.eventBus.emit("sessions", "set", result.session);
      if (result.workspaceLink) deps.eventBus.emit("workspace_sessions", "set", result.workspaceLink);
      return result;
    },
    createQueuedWithEntry,
    queueExistingWithEntry,
    insertEntryForActive,
    claimQueuedForDispatch,
    recoverQueuedDispatchClaim,
    requeueAfterTerminal,
    update,
    ...createSessionAnchorMethods(raw, deps.eventBus, logNoOpSet),
    transitionStatus,
    notifyIdleReply: alerts.idle,
    cancel,
    archive,
    remove: (id: string, files: Parameters<typeof removeSession>[3]) => removeSession(deps, store, id, files),
    resume,
    emitStartedHook,
    emitResumedHook,
    store,
  };
};
