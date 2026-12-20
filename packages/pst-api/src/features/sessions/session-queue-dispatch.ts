import type { HarnessAttachment, QuestionResponse } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "./deps";
import { WorkspaceSessionNotReadyError } from "./harness-workspace-readiness";
import { resolveSessionAttachments } from "./session-attachments";
import type { ExistingSession, PendingQueueEntry } from "./session-scheduler-internals";
import { logStartupFailure } from "./session-startup-failure";
import type { ActiveSession } from "./session-store";
import { resumeAgentSession, spawnAgentSession } from "./spawn-agent";

export const dispatchQueuedEntry = async (
  deps: SessionsRouteDeps,
  session: ExistingSession,
  { queue_position }: Pick<PendingQueueEntry, "queue_position">,
) => {
  // Drain discovery may precede an edit or combine; read the saved request under the scheduling lock.
  const entry = await deps.sessionQueueEntriesService.get(queue_position);
  if (!entry || entry.session_id !== session.id || entry.dispatch_started_at || entry.steering_delivery_json) return;
  const agentId = session.agent!;
  const model = entry.model ?? undefined;
  const cwd = session.cwd ?? undefined;
  const params = entry.params_json ?? undefined;
  const dispatchSession = await deps.sessionService.claimQueuedForDispatch(session.id, entry.queue_position);

  if (!dispatchSession) return;

  const submittedQueuePosition = entry.queue_position;
  let owner: ActiveSession | null = null;
  const removeEntry = () =>
    entry.attachments_json?.length || entry.sender_json
      ? undefined
      : deps.sessionQueueEntriesService.remove(entry.queue_position);
  const fail = async (error: unknown) => {
    // Shutdown can retire a provider while its lookup is pending. Preserve the durable
    // dispatch claim for startup recovery instead of recording a tool failure.
    if (deps.sessionQueueLifecycle.isClosing()) return;
    if (error instanceof WorkspaceSessionNotReadyError && error.retryable) {
      if (owner) deps.sessionService.store.remove(session.id, owner);
      const requeued = await deps.sessionService.recoverQueuedDispatchClaim(
        session.id,
        entry.queue_position,
        dispatchSession.last_request_started,
      );
      if (requeued) return;
    }
    // The queued prompt stays until the failed conversation, and any attachments it submitted, are saved.
    await logStartupFailure(deps, {
      error,
      session: dispatchSession,
      agentId,
      cwd,
      model,
      submittedQueuePosition,
      entry: owner,
    });
  };

  let attachments: HarnessAttachment[];
  try {
    attachments = await resolveSessionAttachments(deps, session.project_id!, entry.attachments_json ?? []);
  } catch (error) {
    // A corrupted attachment ref must fail only this entry, not abort the whole drain loop.
    // fail() transitions to "failed" which re-enters the scheduling lock via the capacity-release
    // drain, so it runs detached rather than awaited to avoid deadlocking the current drain.
    await removeEntry();
    return { settled: fail(error) };
  }

  const request = {
    sessionId: session.id,
    projectId: session.project_id ?? undefined,
    agentId,
    prompt: entry.prompt,
    sender: entry.sender_json ?? undefined,
    attachments,
    model,
    params,
    cwd,
    submittedQueuePosition,
  };
  const agentSessionId = entry.request_kind === "start" ? null : session.agent_session_id;
  const starting = agentSessionId
    ? resumeAgentSession(
        { ...request, agentSessionId, questionResponse: entry.question_response_json as QuestionResponse | undefined },
        deps,
      )
    : spawnAgentSession(request, deps);
  const settled = starting.then(removeEntry, fail);
  owner = deps.sessionService.store.get(session.id);
  if (entry.request_kind === "start" || (!agentSessionId && session.last_request_started === null))
    deps.sessionService.emitStartedHook?.(dispatchSession);
  else deps.sessionService.emitResumedHook?.(dispatchSession);
  return { settled };
};
