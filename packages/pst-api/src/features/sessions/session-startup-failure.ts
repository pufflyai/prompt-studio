import { sessionLogger } from "../../lib/logger";
import type { SessionsRouteDeps } from "./deps";
import { checkpointConversation, SubmissionOutputWriteError } from "./session-checkpoint";
import type { ExistingSession } from "./session-scheduler-internals";
import type { ActiveSession } from "./session-store";

type StartupFailure = {
  error: unknown;
  session: ExistingSession;
  agentId: string;
  cwd?: string;
  model?: string;
  submittedQueuePosition?: number;
  entry?: ActiveSession | null;
};

const cleanUpFailedStart = async (deps: SessionsRouteDeps, input: StartupFailure) => {
  const conversation = await input.entry?.conversationReady.catch(() => null);
  conversation?.close();
  const messages = conversation?.getMessages() ?? [];
  const hasSubmittedReferences = messages.some((message) =>
    message.parts.some(
      (part) => part.type === "file" && input.entry?.submittedAttachmentFileIds.has(part.fileId ?? ""),
    ),
  );
  let saved = false;
  let checkpointSaved = false;
  if (input.entry && conversation && deps.sessionService.store.get(input.session.id) === input.entry) {
    saved = await checkpointConversation(input.session.id, input.entry, deps)
      .then(() => true)
      .catch((error: unknown) => {
        checkpointSaved = error instanceof SubmissionOutputWriteError;
        return false;
      });
  }
  const queue = deps.sessionQueueEntriesService;
  const position = input.submittedQueuePosition;
  const keyed = position !== undefined && (await queue.isSubmission?.(input.session.id, position));
  const outputReady = saved || !conversation;
  if (!keyed && position !== undefined && (!hasSubmittedReferences || saved)) await queue.remove(position);
  if (!hasSubmittedReferences) input.entry?.submittedAttachmentFileIds.clear();
  const checkpointState = checkpointSaved ? "saved" : "pending";
  const submissionOutputPending = keyed && !outputReady ? checkpointState : undefined;
  await deps.sessionService.transitionStatus(
    input.session.id,
    input.entry?.cancellationRequested ? "cancelled" : "failed",
    {
      expectedLastRequestStarted: input.session.last_request_started,
      agentOutcome: true,
      submissionOutputPending,
    },
  );
  if (keyed && position !== undefined && checkpointSaved)
    await queue.markSubmissionCheckpointSaved?.(input.session.id, position);
  if (keyed && position !== undefined && outputReady) {
    await queue.finishSubmissionAfterCheckpoint?.(input.session.id, position);
    await queue.remove(position);
  }
  if ((saved || checkpointSaved) && input.entry) deps.sessionService.store.remove(input.session.id, input.entry);
};

// Startup failures are often handled in detached promise chains. Cleanup errors are logged here
// so they cannot become unhandled rejections that stop serve.
export const logStartupFailure = async (deps: SessionsRouteDeps, input: StartupFailure) => {
  const context = {
    session_id: input.session.id,
    project_id: input.session.project_id,
    agent: input.agentId,
  };
  sessionLogger.error(
    {
      ...context,
      err: input.error,
      event: "session.spawn.failed",
      cwd: input.cwd ?? null,
      model: input.model ?? null,
    },
    "Agent session startup failed",
  );
  try {
    await cleanUpFailedStart(deps, input);
  } catch (err) {
    sessionLogger.error(
      { ...context, err, event: "session.spawn.cleanup_failed" },
      "Agent session startup cleanup failed",
    );
  }
};
