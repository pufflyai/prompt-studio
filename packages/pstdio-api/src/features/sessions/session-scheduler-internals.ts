import type {
  HarnessAttachment,
  HarnessParams,
  QuestionResponse,
  SessionAttachmentRef,
  SessionMessageSender,
} from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "./deps";
import { logStartupFailure } from "./session-startup-failure";
import type { ActiveSession } from "./session-store";
import { resumeAgentSession, spawnAgentSession } from "./spawn-agent";

export type ExistingSession = NonNullable<Awaited<ReturnType<SessionsRouteDeps["sessionService"]["get"]>>>;
export type PendingQueueEntry = Awaited<
  ReturnType<SessionsRouteDeps["sessionQueueEntriesService"]["listPending"]>
>[number];

export type StartExistingInput = {
  submission?: Parameters<SessionsRouteDeps["sessionService"]["insertEntryForActive"]>[0]["submission"];
  sender?: SessionMessageSender;
  session: ExistingSession;
  expectedRun?: { status: ExistingSession["status"]; startedAt: string | null; endedAt: string | null };
  prompt: string;
  cwd?: string;
  agentId?: string;
  model?: string;
  respectCapacity?: boolean;
  questionResponse?: QuestionResponse;
  attachments?: HarnessAttachment[];
  attachmentRefs?: SessionAttachmentRef[];
  params?: HarnessParams;
  signal?: AbortSignal;
};

export type DispatchContext = StartExistingInput & {
  agentId: string;
  switchingAgent: boolean;
  model: string | undefined;
};

const hasAttachmentRefs = (refs: SessionAttachmentRef[] | null | undefined) => (refs?.length ?? 0) > 0;

const projectIdForAgentEnv = (session: ExistingSession) => session.project_id ?? undefined;

let schedulingLock = Promise.resolve();

export const withSchedulingLock = async <T>(operation: () => Promise<T>) => {
  const previous = schedulingLock;
  const { promise, resolve } = Promise.withResolvers<void>();
  schedulingLock = previous.then(() => promise);

  await previous;
  try {
    return await operation();
  } finally {
    resolve();
  }
};

export const hasCreateCapacity = async (deps: SessionsRouteDeps, workspaceId?: string) => {
  const settings = await deps.settingsService.get();
  const limit = settings.max_concurrent_sessions;

  if (limit != null && (await deps.sessionService.countActive()) >= limit) return false;
  return deps.workspaceCapacityService.hasCapacity(workspaceId);
};

export const updateExistingDispatchSelection = async (
  deps: SessionsRouteDeps,
  input: { session: ExistingSession; agentId: string; model?: string; params?: HarnessParams; switchingAgent: boolean },
) => {
  if (input.switchingAgent) {
    await deps.sessionService.update(input.session.id, {
      agent: input.agentId,
      agent_session_id: null,
      last_selected_model: input.model ?? null,
      params_json: input.params ?? null,
    });
    return;
  }

  if (input.params) {
    await deps.sessionService.update(input.session.id, {
      last_selected_model: input.model ?? input.session.last_selected_model,
      params_json: input.params,
    });
    return;
  }

  if (input.model && input.model !== input.session.last_selected_model) {
    await deps.sessionService.update(input.session.id, { last_selected_model: input.model });
  }
};

export const insertFollowUpEntry = async (
  deps: SessionsRouteDeps,
  input: DispatchContext & { transitionToQueued: boolean },
) => {
  if (!input.submission) await updateExistingDispatchSelection(deps, input);

  const payload = {
    id: input.session.id,
    submission: input.submission,
    // A durable continuation uses the existing harness and model. Save its resolved params only on admission.
    sessionParams: input.submission ? input.params : undefined,
    expectedRun: input.expectedRun,
    prompt: input.prompt,
    sender_json: input.sender,
    request_kind: "follow_up",
    question_response_json: input.questionResponse ?? null,
    attachments_json: input.attachmentRefs,
    params_json: input.params ?? {},
    model: input.model ?? null,
  };

  if (input.transitionToQueued) {
    const { entry } = await deps.sessionService.queueExistingWithEntry(payload);
    if (!entry && input.expectedRun) throw new Error("Session execution changed before continuation.");
    return entry?.queue_position ?? null;
  }

  const entry = await deps.sessionService.insertEntryForActive(payload);
  if (!entry && input.expectedRun) throw new Error("Session execution changed before continuation.");
  return entry?.queue_position ?? null;
};

export const insertAbortAwareFollowUp = async (
  deps: SessionsRouteDeps,
  context: DispatchContext,
  transitionToQueued: boolean,
) => {
  context.signal?.throwIfAborted();
  const queuePosition = await insertFollowUpEntry(deps, { ...context, transitionToQueued });
  if (!context.submission && context.signal?.aborted) {
    if (queuePosition !== null) await deps.sessionQueueEntriesService.remove(queuePosition);
    context.signal.throwIfAborted();
  }
  return queuePosition !== null
    ? { status: "queued" as const, queue_position: queuePosition }
    : { status: "dispatched" as const };
};

export const createSubmittedDispatchEntry = async (
  deps: SessionsRouteDeps,
  input: {
    sessionId: string;
    sender?: SessionMessageSender;
    prompt: string;
    requestKind: "start" | "follow_up";
    model?: string;
    questionResponse?: QuestionResponse;
    attachmentRefs?: SessionAttachmentRef[];
    params?: HarnessParams;
  },
) => {
  // Initial requests must survive a restart while the harness is still starting.
  if (input.requestKind === "follow_up" && !hasAttachmentRefs(input.attachmentRefs) && !input.sender) return undefined;

  const entry = await deps.sessionQueueEntriesService.createDispatchStarted({
    session_id: input.sessionId,
    prompt: input.prompt,
    sender_json: input.sender,
    request_kind: input.requestKind,
    model: input.model,
    question_response_json: input.questionResponse ?? null,
    attachments_json: input.attachmentRefs,
    params_json: input.params,
  });

  return entry?.queue_position;
};

export const prepareExistingDispatch = async (deps: SessionsRouteDeps, input: DispatchContext) => {
  const { session, prompt, cwd, agentId, switchingAgent, model, params } = input;

  await updateExistingDispatchSelection(deps, { session, agentId, model: input.model, params, switchingAgent });

  const resumed = await deps.sessionService.resume(session.id, {
    emitResumedHook: false,
    ...(input.expectedRun ? { expectedRun: input.expectedRun } : {}),
  });
  if (!resumed && input.expectedRun) throw new Error("Session execution changed before continuation.");
  if (!resumed) throw new Error(`Session not found: ${session.id}`);
  const dispatchSession = resumed;
  const submittedQueuePosition = await createSubmittedDispatchEntry(deps, {
    sessionId: session.id,
    prompt,
    sender: input.sender,
    requestKind: "follow_up",
    model,
    questionResponse: input.questionResponse,
    attachmentRefs: input.attachmentRefs,
    params,
  });

  const fail = async (error: unknown, entry: ActiveSession | null) => {
    if (deps.sessionQueueLifecycle.isClosing()) return;
    await logStartupFailure(deps, {
      error,
      session: dispatchSession,
      agentId,
      cwd,
      model,
      submittedQueuePosition,
      entry,
    });
  };

  const emitDispatchHook = () => {
    if (session.last_request_started === null) deps.sessionService.emitStartedHook?.(dispatchSession);
    else deps.sessionService.emitResumedHook?.(dispatchSession);
  };

  return async () => {
    if (deps.sessionQueueLifecycle.isClosing()) return;
    let owner: ActiveSession | null = null;
    const onInitialized = (entry: ActiveSession) => {
      owner = entry;
    };
    const launch = async (starting: Promise<unknown>) => {
      if (!input.signal && !input.questionResponse) {
        void deps.sessionQueueLifecycle.run(() =>
          starting.then(
            () => undefined,
            (error) => fail(error, owner),
          ),
        );
        return;
      }
      await deps.sessionQueueLifecycle.run(async () => {
        try {
          await starting;
        } catch (error) {
          if (input.signal?.aborted) {
            if (submittedQueuePosition !== undefined) {
              await deps.sessionQueueEntriesService.remove(submittedQueuePosition);
            }
            await deps.sessionService.cancel(session.id);
          } else {
            await fail(error, owner);
          }
          throw error;
        }
      });
    };

    if (!switchingAgent && session.agent_session_id) {
      await launch(
        resumeAgentSession(
          {
            onInitialized,
            sessionId: session.id,
            projectId: projectIdForAgentEnv(session),
            agentSessionId: session.agent_session_id,
            agentId,
            prompt,
            sender: input.sender,
            attachments: input.attachments,
            model,
            params,
            cwd,
            questionResponse: input.questionResponse,
            submittedQueuePosition,
            signal: input.signal,
          },
          deps,
        ),
      );
      emitDispatchHook();
      return;
    }

    await launch(
      spawnAgentSession(
        {
          onInitialized,
          sessionId: session.id,
          projectId: projectIdForAgentEnv(session),
          agentId,
          prompt,
          sender: input.sender,
          attachments: input.attachments,
          model,
          params,
          cwd,
          submittedQueuePosition,
          signal: input.signal,
        },
        deps,
      ),
    );
    emitDispatchHook();
  };
};
