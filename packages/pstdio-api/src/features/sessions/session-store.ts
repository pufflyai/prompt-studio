import type {
  ApprovalRequest,
  HarnessBackgroundTask,
  HarnessSession,
  HarnessTurnChannel,
  JsonPatch,
  QuestionService,
  SessionMessage,
} from "pstdio-api-contracts";
import { createApprovalService, createEventStore, createQuestionService } from "pstdio-api-runtime-host";
import { createSessionConversation, type SessionConversation } from "./session-conversation";
import { latestReply, sameReply } from "./session-messages";

/** What the host does when a per-session channel signals. The store has no session service of its own. */
export type SessionChannelHooks = {
  onApprovalRequest: (request: ApprovalRequest) => void;
  onIdleReply?: (reply: { id: string; textDigest: string }) => void;
  onQuestionAsked: (id: string) => unknown;
  onQuestionAnswered: () => unknown;
};

export type ActiveSession = {
  /** Exact delegated request; live steering invalidates it until a new provider run. */
  invocationRequestId?: string;
  workbenchOrigin?: import("pstdio-api-contracts").WorkbenchOrigin;
  eventStore: ReturnType<typeof createEventStore>;
  approvalService: ReturnType<typeof createApprovalService>;
  questionService: QuestionService;
  session: HarnessSession | null;
  /** Resolves after a pending native start has returned and cancellation cleanup has settled. */
  startupCleanup?: Promise<void>;
  startupAbort?: AbortController;
  /** Retry completion for a native handle returned before startup tracking was installed. */
  cancellationCleanup?: () => Promise<void>;
  cancellationRequested: boolean;
  submittedAttachmentFileIds: Set<string>;
  conversationReady: Promise<SessionConversation>;
  conversation?: SessionConversation;
  controlInvocations: Set<{ done: Promise<void>; abort: AbortController }>;
  executionSettings?: { model: string | null; params: Record<string, string | boolean> };
  /** Null means recovery proved that this run has no previously committed reply. */
  initialReply?: ReturnType<typeof latestReply> | null;
  checkpointPromise?: Promise<SessionMessage[] | null>;
  /** Ordered durable publications while a provider remains open between turns. */
  contentPublications: Promise<unknown>;
  /** Set while the provider's turn has ended but its run stays open for background tasks. */
  idleTurn: { backgroundTasks: HarnessBackgroundTask[] } | null;
  turns: HarnessTurnChannel;
  /** Queued follow-ups go into an idle turn one at a time, in queue order. */
  idleDelivery: Promise<void>;
  /** The queued request (position and revision) that could not go into the current idle turn. */
  idleTurnSkipped: string | null;
};

export const cancelSessionControls = (entry: ActiveSession | null | undefined) => {
  if (!entry) return;
  for (const control of entry.controlInvocations) control.abort.abort();
  entry.approvalService.dispose();
  entry.questionService.dispose();
};

type OwnerChange = "replaced" | "harness-attached";

export const IDLE_TURN_PATH = "/idle_turn";

// In-memory registry of active sessions (EventStore + channels + harness session per session)
export const createSessionStore = (options: { onIdleTurn?: (sessionId: string) => unknown } = {}) => {
  const sessions = new Map<string, ActiveSession>();
  const listeners = new Set<(id: string, patch?: JsonPatch) => void>();
  const ownerListeners = new Map<string, Set<(change: OwnerChange) => void>>();
  const changed = (id: string, patch?: JsonPatch) => {
    for (const listener of listeners) listener(id, patch);
  };
  const ownerChanged = (id: string, change: OwnerChange = "replaced") => {
    for (const listener of ownerListeners.get(id) ?? []) listener(change);
  };

  const create = (
    sessionId: string,
    hooks: SessionChannelHooks,
    initialize?: (previous: ActiveSession | undefined) => Promise<SessionMessage[]>,
  ) => {
    const existing = sessions.get(sessionId);
    if (existing && !initialize) {
      existing.eventStore.close();
      existing.approvalService.dispose();
      existing.questionService.dispose();
    }

    const eventStore = createEventStore();
    const approvalService = createApprovalService(hooks.onApprovalRequest, {
      onChange: () => {
        eventStore.push({ op: "replace", path: "/approval_requests", value: approvalService.pendingRequests() });
        changed(sessionId, { op: "replace", path: "/approval_requests", value: approvalService.pendingRequests() });
      },
    });
    const questionService = createQuestionService({ onAsk: hooks.onQuestionAsked, onAnswer: hooks.onQuestionAnswered });
    const ready = Promise.withResolvers<SessionConversation>();

    const entry: ActiveSession = {
      eventStore,
      approvalService,
      questionService,
      session: null,
      cancellationRequested: false,
      submittedAttachmentFileIds: new Set(),
      conversationReady: ready.promise,
      controlInvocations: new Set(),
      contentPublications: Promise.resolve(),
      idleTurn: null,
      idleDelivery: Promise.resolve(),
      idleTurnSkipped: null,
      turns: {
        idle: ({ backgroundTasks }) => {
          const reply = entry.conversation && latestReply(entry.conversation.getMessages());
          if (reply && !sameReply(reply, entry.initialReply)) hooks.onIdleReply?.(reply);
          entry.idleTurn = { backgroundTasks };
          entry.idleTurnSkipped = null;
          publishIdleTurn();
          options.onIdleTurn?.(sessionId);
        },
        busy: () => {
          if (!entry.idleTurn) return;
          entry.idleTurn = null;
          publishIdleTurn();
        },
      },
    };
    // Only live streams show this state; it is not conversation content to sync.
    const publishIdleTurn = () => eventStore.push({ op: "replace", path: IDLE_TURN_PATH, value: entry.idleTurn });
    const initializeConversation = (messages: SessionMessage[]) => {
      if (entry.initialReply === undefined) entry.initialReply = latestReply(messages) ?? null;
      entry.conversation = createSessionConversation(eventStore, messages, (patch) => changed(sessionId, patch));
      ready.resolve(entry.conversation);
    };
    sessions.set(sessionId, entry);
    ownerChanged(sessionId);
    if (initialize) {
      void Promise.resolve()
        .then(() => initialize(existing))
        .then((messages) => {
          if (sessions.get(sessionId) !== entry || entry.cancellationRequested)
            throw new DOMException("Session was cancelled", "AbortError");
          initializeConversation(messages);
          changed(sessionId);
        })
        .catch((error) => {
          if (sessions.get(sessionId) === entry) {
            if (existing) sessions.set(sessionId, existing);
            else sessions.delete(sessionId);
            ownerChanged(sessionId);
          }
          eventStore.close();
          approvalService.dispose();
          questionService.dispose();
          ready.reject(error);
        });
    } else initializeConversation([]);
    // Initialization also has readers that arrive after a failed launch.
    void ready.promise.catch(() => undefined);

    return entry;
  };

  const get = (sessionId: string) => sessions.get(sessionId) ?? null;
  const setSession = (sessionId: string, session: HarnessSession, expected = sessions.get(sessionId)) => {
    const entry = sessions.get(sessionId);
    if (!entry || entry !== expected) return false;
    entry.session = session;
    if (entry.cancellationRequested) return false;
    ownerChanged(sessionId, "harness-attached");
    return true;
  };
  const markCancellationRequested = (sessionId: string) => {
    const entry = sessions.get(sessionId);
    if (!entry) return null;
    entry.cancellationRequested = true;
    entry.startupAbort?.abort(new DOMException("Session was cancelled.", "AbortError"));
    cancelSessionControls(entry);
    return entry;
  };
  const remove = (sessionId: string, expected = sessions.get(sessionId)) => {
    const entry = sessions.get(sessionId);
    if (!entry || entry !== expected) return;
    entry.eventStore.close();
    void entry.conversationReady.then((conversation) => conversation.close()).catch(() => undefined);
    entry.approvalService.dispose();
    entry.questionService.dispose();
    sessions.delete(sessionId);
    ownerChanged(sessionId);
  };

  return {
    diagnostics: () => {
      let retainedMessages = 0;
      let subscribers = 0;
      let queuedEvents = 0;
      let queuedBytes = 0;
      for (const entry of sessions.values()) {
        retainedMessages += entry.conversation?.messageCount ?? 0;
        const events = entry.eventStore.diagnostics();
        subscribers += events.subscribers;
        queuedEvents += events.queuedEvents;
        queuedBytes += events.queuedBytes;
      }
      return { activeSessions: sessions.size, retainedMessages, subscribers, queuedEvents, queuedBytes };
    },
    create,
    get,
    setSession,
    markCancellationRequested,
    remove,
    watch(listener: (id: string, patch?: JsonPatch) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    watchOwner(id: string, listener: (change: OwnerChange) => void) {
      const current = ownerListeners.get(id) ?? new Set();
      current.add(listener);
      ownerListeners.set(id, current);
      return () => {
        current.delete(listener);
        if (!current.size && ownerListeners.get(id) === current) ownerListeners.delete(id);
      };
    },
  };
};
