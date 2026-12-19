import type { SessionAttachmentRef, WorkbenchOrigin } from "pstdio-api-contracts";
import { sessionLogger } from "../../lib/logger";
import type { SessionsRouteDeps } from "./deps";
import { captureActiveSteering, rejectQueuedSteering } from "./queued-steering-target";
import { resolveMessageSender } from "./session-message-sender";
import { scheduleAdmittedSessionDispatch } from "./session-queue-drain";
import { deliverSteering } from "./steering-delivery";

import { submittedRequestId } from "./submitted-message-identity";

type Submission = NonNullable<
  Parameters<SessionsRouteDeps["sessionQueueEntriesService"]["createSteeredSubmission"]>[2]
>;

/**
 * Deliver a submission into the session's active run. The submission joins the run's request, so
 * its receipt reports that request's status and reply. Returns false when the run cannot take live
 * input; the caller then queues the submission as an ordinary follow-up.
 *
 * Resolves once the delivery is reserved. The provider can take the input much later, for example
 * after a long tool call, so the handoff continues in the background. If the provider refuses it,
 * the submission becomes an ordinary queued follow-up with its own request.
 */
export const steerSubmission = async (
  deps: SessionsRouteDeps,
  session: { id: string; project_id: string | null; last_request_started: string | null },
  input: { prompt: string; attachments?: SessionAttachmentRef[] },
  submission: Submission,
  workbenchOrigin?: WorkbenchOrigin,
  requestId?: string,
) => {
  const expectedRunStartedAt = session.last_request_started;
  if (!session.project_id || !expectedRunStartedAt) return false;
  const projectId = session.project_id;
  const reserved = Promise.withResolvers<boolean>();
  const requeue = async (entry: { queue_position: number }, deliveryId: string) => {
    await deps.sessionQueueEntriesService.requeueSteeredSubmission(entry.queue_position, deliveryId, submission);
    scheduleAdmittedSessionDispatch(deps);
  };
  const delivery = deliverSteering(deps, session.id, expectedRunStartedAt, async () => {
    const target = await captureActiveSteering(deps, session.id, { expectedRunStartedAt });
    if (target.outcome !== undefined) return target;
    const { owner, runtime, steer, settings } = target;
    const requestPosition = owner.submissionCheckpointPosition;
    if (requestPosition === undefined || (requestId && requestId !== submittedRequestId(session.id, requestPosition)))
      return { outcome: rejectQueuedSteering("unsupported", "The active run has no request to join.") };
    const sender = await resolveMessageSender(deps, projectId, { type: "user" }, workbenchOrigin);
    const attachmentRefs = input.attachments ?? [];
    return {
      outcome: undefined,
      projectId,
      owner,
      runtime,
      steer,
      attachmentRefs,
      claim: async (delivery) => {
        const entry = await deps.sessionQueueEntriesService.createSteeredSubmission(
          {
            session_id: session.id,
            prompt: input.prompt,
            sender_json: sender,
            model: settings.model ?? null,
            params_json: settings.params,
            attachments_json: attachmentRefs,
          },
          { ...delivery, requestPosition },
          submission,
        );
        reserved.resolve(true);
        return entry;
      },
      reject: requeue,
    };
  });
  delivery.then(
    (outcome) => {
      reserved.resolve(false);
      if (outcome.status !== "accepted")
        sessionLogger.info(
          { event: "session.submission_steering", session_id: session.id, status: outcome.status },
          "A live-delivered submission was not confirmed by the provider",
        );
    },
    (error: unknown) => reserved.reject(error),
  );
  return reserved.promise;
};
