import type { HarnessAttachment, HarnessParams, HarnessSession, QuestionResponse } from "pstdio-api-contracts";
import { sessionLogger } from "../../lib/logger";
import { withSessionInvocation } from "../invocation-authority/session";
import type { SessionsRouteDeps } from "./deps";
import { resolveHarnessExecutionCwd, resolveHarnessWorkspace } from "./harness-workspace-readiness";
import { initializeConversation } from "./initialize-conversation";
import { assertUnrestricted } from "./restricted-session-policy";
import { restrictSessionRun } from "./restricted-session-run";
import { resolveSessionInstructionPath } from "./session-instruction-files";
import {
  bindSessionCancellation,
  rejectPersistedSessionCancellation,
  rejectStoreSessionCancellation,
  withStartupCleanup,
} from "./session-request-cancellation";
import type { ActiveSession } from "./session-store";
import { markSubmittedAttachments, submittedAttachmentFileIds } from "./submitted-attachments";
import { submittedMessageSender } from "./submitted-message-identity";
import { prepareSubmittedSender } from "./submitted-message-sender";
import { trackHarnessSession } from "./track-harness-session";
import type { WorkbenchSender } from "./workbench-context";

type SpawnInput = {
  sender?: import("pstdio-api-contracts").SessionMessageSender;
  sessionId: string;
  projectId?: string;
  agentId: string;
  prompt: string;
  attachments?: HarnessAttachment[];
  title?: string;
  model?: string;
  params?: HarnessParams;
  cwd?: string;
  submittedQueuePosition?: number;
  signal?: AbortSignal;
  onInitialized?: (entry: ActiveSession) => void;
};

type SpawnDeps = Pick<SessionsRouteDeps, "harnessRegistry" | "eventBus" | "fileService" | "sessionService"> & {
  invocationAuthority?: SessionsRouteDeps["invocationAuthority"];
  processExitTimeoutMs?: number;
  extensionStorageService?: SessionsRouteDeps["extensionStorageService"];
  accountService?: SessionsRouteDeps["accountService"];
  workspaceCapacityService?: SessionsRouteDeps["workspaceCapacityService"];
  sessionInstructionFiles?: SessionsRouteDeps["sessionInstructionFiles"];
  sessionQueueEntriesService?: SessionsRouteDeps["sessionQueueEntriesService"];
  workspaceSessionService?: SessionsRouteDeps["workspaceSessionService"];
};

const resolveHarness = async (deps: SpawnDeps, agentId: string, projectId?: string) => {
  const harness = await deps.harnessRegistry.get(agentId, { projectId });
  if (harness) return harness;

  if (projectId && (await deps.harnessRegistry.get(agentId))) {
    throw new Error(`Harness not enabled for this project: ${agentId}`);
  }
  throw new Error(`Harness not found: ${agentId}`);
};

const discoverInstructions = async (
  deps: SpawnDeps,
  input: { sessionId: string; projectId?: string; signal?: AbortSignal; restricted?: boolean },
  harness: Awaited<ReturnType<typeof resolveHarness>>,
  workspace: Awaited<ReturnType<typeof resolveHarnessWorkspace>>,
) => {
  if (input.restricted) return undefined;
  const root = workspace?.executionTarget.kind === "local" ? workspace.executionTarget.rootPath : undefined;
  const instructionsPath = await resolveSessionInstructionPath(deps, input.sessionId, root, input.signal);
  if (!instructionsPath) return undefined;
  if (!(await harness.capabilities({ projectId: input.projectId })).includes("SessionInstructionFile"))
    throw new Error("This harness cannot discover the session's AGENTS.md file.");
  return instructionsPath;
};

// Spawns a new harness session and tracks its lifecycle
export const spawnAgentSession = async (input: SpawnInput, deps: SpawnDeps) => {
  input.signal?.throwIfAborted();
  let harness!: Awaited<ReturnType<typeof resolveHarness>>;
  let workspace: Awaited<ReturnType<typeof resolveHarnessWorkspace>>;
  const entry = initializeConversation(
    input.sessionId,
    deps,
    async () => {
      harness = await resolveHarness(deps, input.agentId, input.projectId);
      input.signal?.throwIfAborted();
      workspace = await resolveHarnessWorkspace(deps, input, harness);
    },
    input.signal,
  );
  input.onInitialized?.(entry);
  return withStartupCleanup(entry, input.signal, async (startupSignal) => {
    markSubmittedAttachments(entry, input.attachments);
    entry.executionSettings = { model: input.model ?? null, params: input.params ?? {} };

    const conversation = await entry.conversationReady;
    await prepareSubmittedSender(conversation, input, deps);
    entry.workbenchOrigin = (input.sender as WorkbenchSender | undefined)?.workbenchOrigin;
    startupSignal.throwIfAborted();

    const cwd = resolveHarnessExecutionCwd(workspace, input.cwd);
    const restricted = await restrictSessionRun(
      deps,
      { ...input, signal: startupSignal, events: conversation },
      () => harness.capabilities({ projectId: input.projectId }),
      harness.getRestrictedTarget ? () => harness.getRestrictedTarget!({ projectId: input.projectId }) : undefined,
    );
    let session: HarnessSession;
    try {
      const start = async (invocationToken?: string) =>
        harness.start(
          {
            ...(invocationToken ? { invocationToken } : {}),
            instructionsPath: await discoverInstructions(
              deps,
              { ...input, signal: startupSignal, restricted: Boolean(restricted) },
              harness,
              workspace,
            ),
            prompt: input.prompt,
            attachments: input.attachments,
            model: input.model,
            params: input.params,
            cwd: restricted ? undefined : cwd,
            workspace: restricted ? undefined : workspace,
            restriction: restricted?.restriction,
            sessionId: input.sessionId,
            events: restricted?.events ?? conversation,
            approvals: entry.approvalService,
            questions: entry.questionService,
            turns: entry.turns,
            signal: restricted?.signal ?? startupSignal,
          },
          { projectId: input.projectId },
        );
      session = restricted ? await start() : await withSessionInvocation(input, deps, entry, start);
      if (restricted) session = restricted.wrap(session);
    } catch (error) {
      await restricted?.reject();
      throw error;
    }
    const throwIfCancelled = await bindSessionCancellation(startupSignal, session, deps, input.sessionId, entry);

    if (session.agentSessionId) {
      await deps.sessionService.update(input.sessionId, { agent_session_id: session.agentSessionId });
    }
    await throwIfCancelled();
    await rejectPersistedSessionCancellation(session, deps, input.sessionId, entry);
    await throwIfCancelled();

    if (!deps.sessionService.store.setSession(input.sessionId, session, entry)) {
      await rejectStoreSessionCancellation(session, deps, input.sessionId, entry);
    }
    trackHarnessSession(
      input.sessionId,
      session,
      entry.eventStore.subscribe({ activityOnly: true }),
      deps,
      {
        submittedAttachmentFileIds: submittedAttachmentFileIds(input.attachments),
        sender: submittedMessageSender(input),
        prompt: input.prompt,
        submittedQueuePosition: input.submittedQueuePosition,
      },
      entry,
    );

    return session;
  });
};

type ResumeInput = {
  sender?: import("pstdio-api-contracts").SessionMessageSender;
  sessionId: string;
  projectId?: string;
  agentSessionId: string;
  agentId: string;
  prompt: string;
  attachments?: HarnessAttachment[];
  model?: string;
  params?: HarnessParams;
  cwd?: string;
  questionResponse?: QuestionResponse;
  submittedQueuePosition?: number;
  signal?: AbortSignal;
  onInitialized?: (entry: ActiveSession) => void;
};

// Resumes an existing harness session with a follow-up prompt
export const resumeAgentSession = async (input: ResumeInput, deps: SpawnDeps) => {
  input.signal?.throwIfAborted();
  await assertUnrestricted(deps, input.projectId, input.sessionId);
  let harness!: Awaited<ReturnType<typeof resolveHarness>>;
  let workspace: Awaited<ReturnType<typeof resolveHarnessWorkspace>>;
  const entry = initializeConversation(
    input.sessionId,
    deps,
    async () => {
      harness = await resolveHarness(deps, input.agentId, input.projectId);
      input.signal?.throwIfAborted();
      workspace = await resolveHarnessWorkspace(deps, input, harness);
    },
    input.signal,
  );
  input.onInitialized?.(entry);
  markSubmittedAttachments(entry, input.attachments);
  entry.executionSettings = { model: input.model ?? null, params: input.params ?? {} };

  const conversation = await entry.conversationReady;
  await prepareSubmittedSender(conversation, input, deps);
  entry.workbenchOrigin = (input.sender as WorkbenchSender | undefined)?.workbenchOrigin;
  input.signal?.throwIfAborted();

  const instructionsPath = await discoverInstructions(deps, input, harness, workspace);
  const session = await withSessionInvocation(input, deps, entry, (invocationToken) =>
    harness.resume(
      {
        ...(invocationToken ? { invocationToken } : {}),
        agentSessionId: input.agentSessionId,
        instructionsPath,
        prompt: input.prompt,
        attachments: input.attachments,
        model: input.model,
        params: input.params,
        cwd: input.cwd,
        workspace: workspace!,
        sessionId: input.sessionId,
        events: conversation,
        messageOffset: conversation.getMessages().length,
        questionResponse: input.questionResponse,
        approvals: entry.approvalService,
        questions: entry.questionService,
        turns: entry.turns,
        signal: input.signal,
      },
      { projectId: input.projectId },
    ),
  );
  const throwIfCancelled = await bindSessionCancellation(input.signal, session, deps, input.sessionId, entry);
  await throwIfCancelled();
  await rejectPersistedSessionCancellation(session, deps, input.sessionId, entry);
  await throwIfCancelled();

  if (!deps.sessionService.store.setSession(input.sessionId, session, entry)) {
    await rejectStoreSessionCancellation(session, deps, input.sessionId, entry);
  }
  trackHarnessSession(
    input.sessionId,
    session,
    entry.eventStore.subscribe({ activityOnly: true }),
    deps,
    {
      submittedAttachmentFileIds: submittedAttachmentFileIds(input.attachments),
      sender: submittedMessageSender(input),
      prompt: input.prompt,
      submittedQueuePosition: input.submittedQueuePosition,
    },
    entry,
  );

  return session;
};

type ReattachInput = {
  sender?: import("pstdio-api-contracts").SessionMessageSender;
  prompt?: string;
  sessionId: string;
  projectId?: string;
  agentSessionId: string;
  agentId: string;
  cwd?: string;
  submittedAttachmentFileIds?: string[];
  submittedQueuePosition?: number;
  signal?: AbortSignal;
  onInitialized?: (entry: ActiveSession) => void;
};

const stopSessionReturnedAfterReattachAbort = (session: HarnessSession, sessionId: string) => {
  void Promise.resolve()
    .then(() => session.stop())
    .catch((error) =>
      sessionLogger.error(
        { err: error, event: "session.reattach_late_stop.failed", session_id: sessionId },
        "Failed to stop a harness session returned after reattach was aborted",
      ),
    );
};

const waitForHarnessReattach = (task: Promise<HarnessSession>, sessionId: string, signal?: AbortSignal) => {
  if (!signal) return task;
  let settled = false;
  return new Promise<HarnessSession>((resolve, reject) => {
    const finish = (settle: () => void) => {
      if (settled) return false;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      settle();
      return true;
    };
    const onAbort = () => finish(() => reject(signal.reason));
    task.then(
      (session) => {
        if (!finish(() => resolve(session))) stopSessionReturnedAfterReattachAbort(session, sessionId);
      },
      (error) => finish(() => reject(error)),
    );
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
};

// Reattaches to a harness session that was orphaned (e.g. by a server restart)
export const reattachAgentSession = async (input: ReattachInput, deps: SpawnDeps) => {
  input.signal?.throwIfAborted();
  await assertUnrestricted(deps, input.projectId, input.sessionId);
  let harness!: Awaited<ReturnType<typeof resolveHarness>>;
  let workspace: Awaited<ReturnType<typeof resolveHarnessWorkspace>>;
  const entry = initializeConversation(
    input.sessionId,
    deps,
    async () => {
      harness = await resolveHarness(deps, input.agentId, input.projectId);
      input.signal?.throwIfAborted();
      workspace = await resolveHarnessWorkspace(deps, input, harness);
    },
    input.signal,
    "reattach",
  );
  input.onInitialized?.(entry);
  entry.workbenchOrigin = (input.sender as WorkbenchSender | undefined)?.workbenchOrigin;
  const conversation = await entry.conversationReady;
  input.signal?.throwIfAborted();

  if (!harness.supportsReattach) throw new Error(`Harness does not support reattach: ${input.agentId}`);
  const instructionsPath = await discoverInstructions(deps, input, harness, workspace);
  const session = await waitForHarnessReattach(
    harness.reattach(
      {
        instructionsPath,
        sessionId: input.sessionId,
        agentSessionId: input.agentSessionId,
        cwd: input.cwd,
        workspace: workspace!,
        events: conversation,
        signal: input.signal,
      },
      { projectId: input.projectId },
    ),
    input.sessionId,
    input.signal,
  );
  if (input.signal?.aborted) {
    stopSessionReturnedAfterReattachAbort(session, input.sessionId);
    input.signal.throwIfAborted();
  }

  if (!deps.sessionService.store.setSession(input.sessionId, session, entry)) {
    await rejectStoreSessionCancellation(session, deps, input.sessionId, entry);
  }
  trackHarnessSession(
    input.sessionId,
    session,
    entry.eventStore.subscribe({ activityOnly: true }),
    deps,
    {
      submittedAttachmentFileIds: input.submittedAttachmentFileIds ?? [],
      sender: submittedMessageSender(input),
      prompt: input.prompt,
      submittedQueuePosition: input.submittedQueuePosition,
    },
    entry,
  );

  return session;
};
