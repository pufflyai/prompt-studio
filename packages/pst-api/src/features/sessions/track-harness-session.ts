import type { HarnessSession, SessionMessage } from "pstdio-api-contracts";
import { resolveHarnessExit } from "pstdio-api-runtime-host";
import { sessionLogger } from "../../lib/logger";
import type { SessionsRouteDeps } from "./deps";
import { checkpointConversation, SubmissionOutputWriteError } from "./session-checkpoint";
import { type ActiveSession, cancelSessionControls } from "./session-store";
import { hasSubmittedMessageCheckpoint } from "./submitted-message-checkpoint";
import { submittedRequestId } from "./submitted-message-identity";

type TrackingDeps = Pick<SessionsRouteDeps, "fileService" | "sessionService"> & {
  processExitTimeoutMs?: number;
  sessionQueueEntriesService?: SessionsRouteDeps["sessionQueueEntriesService"];
};

const DEFAULT_PROCESS_EXIT_TIMEOUT_MS = 10 * 60 * 1000;

const finishControls = async (entry: ActiveSession | null, status: string) => {
  if (!entry) return;
  // Stop accepting controls before waiting for those already using this conversation.
  entry.session = null;
  if (status !== "completed") cancelSessionControls(entry);
  await Promise.all(Array.from(entry.controlInvocations, (control) => control.done));
};

type SubmittedMessages = {
  submittedAttachmentFileIds: string[];
  submittedQueuePosition?: number;
  reattached?: true;
  sender?: SessionMessage["sender"];
  prompt?: string;
};
const saveCompletedConversation = async (
  sessionId: string,
  entry: ActiveSession | null,
  deps: TrackingDeps,
  completed: boolean,
) => {
  if (entry) {
    let checkpointSaved = false;
    const messages = await checkpointConversation(sessionId, entry, deps, completed).catch((err) => {
      checkpointSaved = err instanceof SubmissionOutputWriteError;
      sessionLogger.error(
        {
          err,
          event: "session.messages.persist.error",
          session_id: sessionId,
        },
        "Failed to persist session messages on session exit",
      );
      return null;
    });

    return { messages, checkpointSaved };
  }
  sessionLogger.warn(
    {
      event: "session.store.missing_on_exit",
      session_id: sessionId,
    },
    "No store entry found on session exit; messages were not persisted",
  );

  return { messages: null, checkpointSaved: false };
};

const pendingSubmissionOutput = (messages: SessionMessage[] | null, checkpointSaved: boolean, position?: number) => {
  if (messages || position === undefined) return undefined;
  return checkpointSaved ? "saved" : "pending";
};

const markCancelledCheckpoint = async (
  sessionId: string,
  position: number | undefined,
  checkpointSaved: boolean,
  deps: TrackingDeps,
) => {
  if (checkpointSaved && position !== undefined)
    await deps.sessionQueueEntriesService?.markSubmissionCheckpointSaved?.(sessionId, position);
};

const checkpointEvidence = (messages: SessionMessage[] | null, checkpointSaved: boolean, entry: ActiveSession | null) =>
  messages ?? (checkpointSaved ? (entry?.conversation?.getMessages() ?? null) : null);

const unverifiedReattachedRequest = async (
  sessionId: string,
  deps: TrackingDeps,
  messages: SessionMessage[] | null,
  submitted?: SubmittedMessages,
) => {
  const position = submitted?.submittedQueuePosition;
  if (!submitted?.reattached || position === undefined || !messages) return undefined;
  if (
    messages.some(
      (message) => message.role === "user" && message.sender?.requestId === submittedRequestId(sessionId, position),
    )
  )
    return undefined;
  const queue = deps.sessionQueueEntriesService;
  if (!(await queue?.isSubmission?.(sessionId, position))) return undefined;
  return () => queue?.failSubmissionWithoutCheckpoint?.(sessionId, position);
};

const prepareCheckpointSettlement = async (
  sessionId: string,
  deps: TrackingDeps,
  messages: SessionMessage[] | null,
  submitted?: SubmittedMessages,
) => {
  const position = submitted?.submittedQueuePosition;
  const queue = deps.sessionQueueEntriesService;
  if (!messages || !submitted || position === undefined || !queue) return;
  const canRemoveGuard = hasSubmittedMessageCheckpoint(messages, submitted);
  if (!(await queue.isSubmission?.(sessionId, position))) {
    if (canRemoveGuard) await queue.remove(position);
    return;
  }
  // Keep the attachment guard until both the transcript and its receipt are durable.
  return async () => {
    await queue.finishSubmissionAfterCheckpoint?.(sessionId, position);
    if (canRemoveGuard) await queue.remove(position);
  };
};

export const trackHarnessSession = (
  sessionId: string,
  session: Pick<HarnessSession, "done" | "stop" | "timeoutStrategy">,
  activity: AsyncIterable<unknown>,
  deps: TrackingDeps,
  submitted?: SubmittedMessages,
  entry: ActiveSession | null = deps.sessionService.store.get(sessionId),
) => {
  if (entry) entry.submissionCheckpointPosition = submitted?.submittedQueuePosition;
  let timedOut = false;
  return resolveHarnessExit({
    session,
    activity,
    timeoutMs: deps.processExitTimeoutMs ?? DEFAULT_PROCESS_EXIT_TIMEOUT_MS,
    onTimeout: () => {
      timedOut = true;
      sessionLogger.error(
        {
          event: "session.process.timeout",
          session_id: sessionId,
          timeout_ms: deps.processExitTimeoutMs ?? DEFAULT_PROCESS_EXIT_TIMEOUT_MS,
        },
        "Harness session timed out without new events; stopping it",
      );
    },
  })
    .then(async (exit) => {
      // An ended run has no idle turn; open streams must not keep showing one.
      entry?.turns.busy();
      await finishControls(entry, exit.status);
      // The run is over, so nobody can answer an open question any more. Closing the channel here
      // rather than in `store.remove` keeps a failed checkpoint from leaving an answerable ask.
      entry?.questionService.dispose();

      if (deps.sessionService.store.get(sessionId) !== entry) return;
      const { messages, checkpointSaved } = await saveCompletedConversation(
        sessionId,
        entry,
        deps,
        exit.status === "completed",
      );
      const settleCheckpoint = await prepareCheckpointSettlement(sessionId, deps, messages, submitted);
      const releaseConversation = () => {
        if ((messages || checkpointSaved) && entry) deps.sessionService.store.remove(sessionId, entry);
      };

      if (deps.sessionService.store.get(sessionId) !== entry) return;
      const current = await deps.sessionService.get(sessionId);
      if (deps.sessionService.store.get(sessionId) !== entry) return;
      if (current?.status === "cancelled") {
        await markCancelledCheckpoint(sessionId, submitted?.submittedQueuePosition, checkpointSaved, deps);
        await settleCheckpoint?.();
        releaseConversation();
        return;
      }

      if (exit.status === "failed") {
        sessionLogger.error(
          {
            event: "session.process.exit.failed",
            session_id: sessionId,
          },
          "Harness session exited with failure",
        );
      }
      const observed = checkpointEvidence(messages, checkpointSaved, entry);
      const failUnverified = await unverifiedReattachedRequest(sessionId, deps, observed, submitted);
      await deps.sessionService.transitionStatus(sessionId, exit.status, {
        expectedOwner: entry,
        agentOutcome: !failUnverified && !!entry,
        exitCause: timedOut ? "timeout" : undefined,
        submissionOutputPending: failUnverified
          ? "pending"
          : pendingSubmissionOutput(messages, checkpointSaved, submitted?.submittedQueuePosition),
      });
      // Stop can win after the session read, even when both transitions report cancelled.
      if (!messages) await markCancelledCheckpoint(sessionId, submitted?.submittedQueuePosition, checkpointSaved, deps);
      await (failUnverified ?? settleCheckpoint)?.();
      releaseConversation();
    })
    .catch((err) => {
      sessionLogger.error(
        {
          err,
          event: "session.process.exit_tracking.error",
          session_id: sessionId,
        },
        "Session exit tracking failed",
      );
    });
};
