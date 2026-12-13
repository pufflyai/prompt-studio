import { sessionLogger } from "../../lib/logger";
import type { SessionsRouteDeps } from "./deps";
import type { CreateSessionInput, StartOrQueueResult } from "./session-scheduler-types";

export type { StartOrQueueResult } from "./session-scheduler-types";

import { ANSWER_WITH_FILES_ERROR, hasPendingProviderQuestion, QuestionReplyRejectedError } from "./live-question-reply";
import { assertSessionInstructionHarness, publishWithSessionInstruction } from "./session-instruction-files";
import { prepareHostQuestionDelivery } from "./session-question-delivery";
import { reserveQuestionDispatch } from "./session-question-dispatch";
import { createSessionQueueDrain } from "./session-queue-drain";
import { prepareQueuedSessionRecovery } from "./session-queue-recovery";
import { SessionCancellationCleanupError } from "./session-request-cancellation";
import {
  createSubmittedDispatchEntry,
  type ExistingSession,
  hasCreateCapacity,
  insertAbortAwareFollowUp,
  prepareExistingDispatch,
  type StartExistingInput,
  updateExistingDispatchSelection,
  withSchedulingLock,
} from "./session-scheduler-internals";
import { logStartupFailure } from "./session-startup-failure";
import { spawnAgentSession } from "./spawn-agent";

const runOnCreated = async (
  deps: SessionsRouteDeps,
  session: ExistingSession,
  hook: CreateSessionInput["onCreated"],
  cleanup: { drainAfterLock: boolean },
) => {
  try {
    await hook?.(session);
  } catch (error) {
    if (session.status === "queued") {
      await deps.sessionService.cancel(session.id);
    } else {
      await deps.sessionService.transitionStatus(session.id, "failed", { drainCapacity: false });
      cleanup.drainAfterLock = true;
    }
    throw error;
  }
};

const resolveDispatchContext = async (deps: SessionsRouteDeps, input: StartExistingInput, fresh: ExistingSession) => {
  const agentId = input.agentId ?? fresh.agent!;
  const switchingAgent = input.agentId != null && input.agentId !== fresh.agent;
  if (switchingAgent) await assertSessionInstructionHarness(deps, fresh, agentId);
  const model = input.model ?? (switchingAgent ? undefined : (fresh.last_selected_model ?? undefined));
  const params = input.params ?? (switchingAgent ? undefined : (fresh.params_json ?? undefined));
  return { ...input, session: fresh, agentId, switchingAgent, model, params };
};

const startScheduledSession = async (
  deps: SessionsRouteDeps,
  input: CreateSessionInput,
  session: ExistingSession,
  submittedQueuePosition?: number,
) => {
  if (input.signal?.aborted) {
    if (submittedQueuePosition !== undefined) await deps.sessionQueueEntriesService.remove(submittedQueuePosition);
    await deps.sessionService.cancel(session.id);
    input.signal.throwIfAborted();
  }
  if (deps.sessionQueueLifecycle.isClosing()) return;

  const spawning = spawnAgentSession(
    {
      sessionId: session.id,
      projectId: input.projectId,
      agentId: input.agentId,
      prompt: input.prompt,
      sender: input.sender,
      attachments: input.attachments,
      title: input.title,
      model: input.model,
      params: input.params,
      cwd: input.cwd,
      submittedQueuePosition,
      signal: input.signal,
    },
    deps,
  );
  const owner = deps.sessionService.store.get(session.id);
  const fail = async (error: unknown) => {
    // A host stopping before launch leaves the durable request for restart recovery.
    if (deps.sessionQueueLifecycle.isClosing()) return;
    await logStartupFailure(deps, {
      error,
      session,
      agentId: input.agentId,
      cwd: input.cwd,
      model: input.model,
      submittedQueuePosition,
      entry: owner,
    });
  };
  // The session and its initial request are durable. Startup now belongs to the host,
  // just as it does for REST-created sessions, rather than the command that requested it.
  void deps.sessionQueueLifecycle.run(() =>
    spawning
      .then(
        async () => {
          if (submittedQueuePosition !== undefined && !input.attachmentRefs?.length && !input.sender) {
            await deps.sessionQueueEntriesService.remove(submittedQueuePosition);
          }
        },
        async (error) => {
          if (input.signal?.aborted && !(error instanceof SessionCancellationCleanupError)) {
            if (submittedQueuePosition !== undefined)
              await deps.sessionQueueEntriesService.remove(submittedQueuePosition);
            await deps.sessionService.cancel(session.id);
            return;
          }
          await fail(error);
        },
      )
      // Startup has already succeeded or failed here. A queue bookkeeping error must not change that outcome.
      .catch((err) =>
        sessionLogger.error(
          { err, event: "session.spawn.cleanup_failed", session_id: session.id, project_id: input.projectId },
          "Agent session startup cleanup failed",
        ),
      ),
  );
};

const assertObservedRun = (input: StartExistingInput, fresh: ExistingSession) => {
  const expected = input.expectedRun;
  if (
    expected &&
    (fresh.status !== expected.status ||
      fresh.last_request_started !== expected.startedAt ||
      fresh.last_request_ended !== expected.endedAt)
  )
    throw new Error("Session execution changed before continuation.");
};

const queueCreatedSession = async (
  deps: SessionsRouteDeps,
  input: CreateSessionInput,
  cleanup: { drainAfterLock: boolean },
) => {
  const create = () =>
    deps.sessionService.createQueuedWithEntry(
      {
        id: input.id,
        submission: input.submission,
        submissionWorkspaceId: input.submission ? input.workspaceId : undefined,
        project_id: input.projectId,
        title: input.title,
        agent: input.agentId,
        last_selected_model: input.model,
        original_session_id: input.originalSessionId,
        cwd: input.cwd,
        anchors: input.anchors,
        params_json: input.params,
        prompt: input.prompt,
        sender_json: input.sender,
        attachments_json: input.attachmentRefs,
        request_kind: "start",
      },
      { emitStartedHook: false },
    );
  const submission = input.submission;
  const binding = submission?.instructions
    ? { extension_id: submission.extension_id, asset: submission.instructions }
    : undefined;
  const queued = await publishWithSessionInstruction(deps, input.projectId, binding, create, input.signal);
  await runOnCreated(deps, queued, input.onCreated, cleanup);
  if (!input.submission && input.signal?.aborted) {
    await deps.sessionService.cancel(queued.id);
    input.signal.throwIfAborted();
  }

  return { session: queued, shouldStart: false };
};

export const createSessionScheduler = (deps: SessionsRouteDeps) => {
  const drainQueue = createSessionQueueDrain(deps);

  const createSession = async (input: CreateSessionInput) => {
    input.signal?.throwIfAborted();
    const cleanup = { drainAfterLock: false };
    let scheduled!: { session: ExistingSession; shouldStart: boolean; submittedQueuePosition?: number };

    try {
      scheduled = await withSchedulingLock(async () => {
        input.signal?.throwIfAborted();
        const hasFirstMessage = Boolean(input.prompt.trim() || input.attachments?.length);
        const hasCapacity = !hasFirstMessage || (await hasCreateCapacity(deps, input.workspaceId));

        if (!hasCapacity || input.submission) {
          return queueCreatedSession(deps, input, cleanup);
        }

        const started = await deps.sessionService.create(
          {
            id: input.id,
            project_id: input.projectId,
            title: input.title,
            agent: input.agentId,
            last_selected_model: input.model,
            original_session_id: input.originalSessionId,
            cwd: input.cwd,
            anchors: input.anchors,
            params_json: input.params,
            status: hasFirstMessage ? undefined : "completed",
          },
          { emitStartedHook: false },
        );
        await runOnCreated(deps, started, input.onCreated, cleanup);
        if (input.signal?.aborted) {
          await deps.sessionService.cancel(started.id);
          input.signal.throwIfAborted();
        }
        if (!hasFirstMessage) return { session: started, shouldStart: false };
        const submittedQueuePosition = await createSubmittedDispatchEntry(deps, {
          sessionId: started.id,
          prompt: input.prompt,
          sender: input.sender,
          requestKind: "start",
          model: input.model,
          attachmentRefs: input.attachmentRefs,
          params: input.params,
        });

        return { session: started, shouldStart: true, submittedQueuePosition };
      });
    } catch (error) {
      if (cleanup.drainAfterLock) {
        await drainQueue();
      }
      throw error;
    }

    const { session, shouldStart, submittedQueuePosition } = scheduled;

    if (!shouldStart) {
      return session;
    }

    await startScheduledSession(deps, input, session, submittedQueuePosition);
    deps.sessionService.emitStartedHook?.(session);

    return session;
  };

  const reserveExistingDispatch = async (input: StartExistingInput) => {
    input.signal?.throwIfAborted();
    // Re-read session status inside the lock so we don't race a terminal transition that landed
    // between endpoint entry and lock acquisition.
    const fresh = await deps.sessionService.get(input.session.id);
    if (!fresh) throw new Error(`Session not found: ${input.session.id}`);
    assertObservedRun(input, fresh);
    const context = await resolveDispatchContext(deps, input, fresh);
    const status = fresh.status;

    if (input.submission) {
      return insertAbortAwareFollowUp(deps, context, !["in_progress", "awaiting_input", "queued"].includes(status));
    }

    // A live run waiting on its own question takes the answer in place: the harness is still
    // attached and finishes the turn with it. Queueing or resuming would start a second run.
    const live = deps.sessionService.store.get(input.session.id);
    if (live?.questionService.hasPending(input.questionResponse?.callId)) {
      input.signal?.throwIfAborted();
      if (input.attachments?.length) throw new QuestionReplyRejectedError(ANSWER_WITH_FILES_ERROR);
      // The answer cannot switch the running agent, but the selection still applies to the next run.
      await updateExistingDispatchSelection(deps, context);
      const confirm = await prepareHostQuestionDelivery(live, input.questionResponse);
      live.questionService.answer(input.questionResponse ?? input.prompt);
      return confirm;
    }

    if (input.questionResponse) return reserveQuestionDispatch(deps, context, live);

    if (status === "in_progress" || status === "awaiting_input") {
      return insertAbortAwareFollowUp(deps, context, false);
    }

    if (status === "queued") return insertAbortAwareFollowUp(deps, context, false);
    const workspace = await deps.workspaceSessionService.getWorkspaceBySessionId(fresh.id);
    if (input.respectCapacity && !(await hasCreateCapacity(deps, workspace?.id))) {
      return insertAbortAwareFollowUp(deps, context, true);
    }

    input.signal?.throwIfAborted();
    return prepareExistingDispatch(deps, context);
  };

  const startOrQueueExisting = async (input: StartExistingInput): Promise<StartOrQueueResult> => {
    if (input.questionResponse) {
      const owner = deps.sessionService.store.get(input.session.id);
      if (
        owner?.session &&
        !owner.session.replyQuestion &&
        !owner.questionService.hasPending() &&
        (await hasPendingProviderQuestion(owner, input.questionResponse))
      ) {
        // A provider without live replies may recover an unanswered question after its run ends.
        // Recheck that conversation: an answer already consumed must never become a new turn.
        await owner.session.done;
        if (!(await hasPendingProviderQuestion(owner, input.questionResponse)))
          throw new QuestionReplyRejectedError("Question request is no longer pending.");
      }
    }
    const result = await withSchedulingLock(() => reserveExistingDispatch(input));
    if (typeof result !== "function") return result;
    await result();
    return { status: "dispatched" };
  };

  const recoverQueuedSessions = async () => {
    const recover = await prepareQueuedSessionRecovery(deps);
    await recover();
  };

  const work = deps.projectService?.work;
  return {
    createSession: (input: CreateSessionInput) =>
      work
        ? work.run(
            input.projectId,
            (signal) => createSession(input.signal ? { ...input, signal } : input),
            input.signal,
          )
        : createSession(input),
    startOrQueueExisting: (input: StartExistingInput) =>
      work && input.session.project_id
        ? work.run(
            input.session.project_id,
            (signal) => startOrQueueExisting(input.signal ? { ...input, signal } : input),
            input.signal,
          )
        : startOrQueueExisting(input),
    drainQueue,
    recoverQueuedSessions,
  };
};
