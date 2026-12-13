import type { CreateSessionInput, WorkbenchOrigin } from "pstdio-api-contracts";
import { createReadBoundary } from "pstdio-extensions";
import { emitActivityEvent } from "../activity/activity-events";
import { ProjectFolderMissingError } from "../projects/project-folder-missing";
import type { SessionsRouteDeps } from "./deps";
import { resolveCreateSessionAgent, resolveCreateSessionModel } from "./endpoints/resolve-create-session";
import { needsProjectFolder } from "./endpoints/resolve-create-workspace";
import { resolveHarnessRunParams } from "./harness-params";
import { resolveSessionCwd } from "./resolve-session-cwd";
import { withResolvedSubmittingSessionAttachments } from "./session-attachments";
import { createSessionHarnessOperation } from "./session-harness-commands";
import { resolveMessageSender } from "./session-message-sender";
import { scheduleAdmittedSessionDispatch } from "./session-queue-drain";
import { createSessionScheduler } from "./session-scheduler";

type SessionProject = NonNullable<Awaited<ReturnType<SessionsRouteDeps["projectService"]["get"]>>>;
type SessionWorkspace = NonNullable<Awaited<ReturnType<SessionsRouteDeps["workspaceService"]["get"]>>>;
type LocalSessionInput = Omit<CreateSessionInput, "project_id" | "device_id" | "workspace_id">;

type LocalSessionCaller = {
  /** Core-only admission marker: preserve the validated restricted model/params without ordinary discovery/defaults. */
  restricted?: boolean;
  reservedSessionId?: string;
  kind: "http" | "extension";
  signal?: AbortSignal;
  instructions?: string;
  submission?: Parameters<SessionsRouteDeps["sessionService"]["createQueuedWithEntry"]>[0]["submission"];
  workbenchOrigin: () => WorkbenchOrigin | undefined;
};

export class SessionAgentSelectionError extends Error {}
export class SessionProjectFolderRequiredError extends ProjectFolderMissingError {}

// Use only before either the scheduler or the native operation can persist a session.
export class SessionCreateRefused extends Error {
  constructor(reason: unknown) {
    super(reason instanceof Error ? reason.message : String(reason), { cause: reason });
    this.name = "SessionCreateRefused";
  }
}

const prepareSessionInstructions = async (
  deps: SessionsRouteDeps,
  workspaceRoot: string | null | undefined,
  caller: LocalSessionCaller,
  harness: Awaited<ReturnType<SessionsRouteDeps["harnessRegistry"]["get"]>> | undefined,
  signal?: AbortSignal,
) => {
  const { submission, instructions } = caller;
  if (!submission || instructions === undefined) return submission;
  try {
    if (!workspaceRoot) throw new Error("Agent instructions require an available local workspace.");
    const projectId = submission.project_id;
    const supported = await harness?.capabilities({ projectId });
    if (!supported?.includes("SessionInstructionFile") || !deps.sessionInstructionFiles)
      throw new Error("This harness cannot discover a session-scoped AGENTS.md file.");
    const snapshot = await deps.sessionInstructionFiles.stage(
      { workbenchId: projectId, extensionId: submission.extension_id },
      workspaceRoot,
      instructions,
      signal,
    );
    return { ...submission, instructions: snapshot };
  } catch (error) {
    signal?.throwIfAborted();
    throw new SessionCreateRefused(error);
  }
};

export const createLocalSession = async (
  deps: SessionsRouteDeps,
  context: { project: SessionProject; workspace: SessionWorkspace },
  input: LocalSessionInput,
  caller: LocalSessionCaller,
) => {
  const { project, workspace } = context;
  const projectId = project.id;
  const workspaceId = workspace.id;
  const fromExtension = caller.kind === "extension";
  const requestSignal = fromExtension ? caller.signal : undefined;
  const read = createReadBoundary(requestSignal);
  let cwd = fromExtension ? undefined : await resolveSessionCwd(deps, projectId, workspaceId);

  const selected = await resolveCreateSessionAgent(input.agent, project, deps.harnessRegistry);
  if (selected.type === "error" || !selected.agentId) {
    const message =
      selected.type === "error"
        ? selected.error
        : "No harness available. Install and enable a harness extension first.";
    if (fromExtension) throw new SessionCreateRefused(message);
    throw new SessionAgentSelectionError(message);
  }
  const { agentId, harness } = selected;
  if (needsProjectFolder(workspace, harness)) {
    const error = new SessionProjectFolderRequiredError();
    if (fromExtension) error.name = "SessionCreateRefused";
    throw error;
  }

  if (fromExtension) cwd = await resolveSessionCwd(deps, projectId, workspaceId);
  const submission = await prepareSessionInstructions(deps, cwd, caller, harness, requestSignal);

  const model = caller.restricted
    ? input.model
    : await resolveCreateSessionModel(input.model, project, agentId, deps.harnessRegistry, {
        requestAgentWasOmitted: !input.agent,
      }).catch((error: unknown) => {
        if (!fromExtension) throw error;
        requestSignal?.throwIfAborted();
        throw new SessionCreateRefused(error);
      });
  const params = caller.restricted
    ? input.params
    : await resolveHarnessRunParams(deps, { projectId, agentId, model, overrides: input.params });

  const recordCreation = (session: { id: string; title: string; status: string }) =>
    emitActivityEvent(deps, {
      projectId,
      resourceType: "session",
      resourceId: session.id,
      eventType: "session_created",
      summary: `Created session ${session.title}`,
      payload: { status: session.status, workspace_id: workspaceId },
    });

  const onCreated = async (session: { id: string; title: string; status: string }) => {
    if (!caller.submission) await deps.workspaceSessionService.link(workspaceId, session.id);
    else {
      const created = await deps.sessionService.get(session.id);
      if (!created) throw new Error("Admitted session was removed before publication.");
      deps.eventBus.emit("workspace_sessions", "set", {
        id: session.id,
        session_id: session.id,
        workspace_id: workspaceId,
        created_at: created.created_at,
      });
    }
    // REST records activity before dispatch. Extension activity can fail after admission.
    if (!fromExtension) await recordCreation(session);
  };

  const creation = input.operation
    ? await createSessionHarnessOperation(
        deps,
        {
          workspaceId,
          project_id: projectId,
          title: input.title,
          agent: agentId,
          last_selected_model: model,
          params_json: params,
          original_session_id: input.original_session_id,
          cwd,
          anchors: input.anchors,
        },
        input.operation,
        onCreated,
        caller.signal,
        caller.workbenchOrigin(),
      ).then((session) => ({ session, operationResult: session.operation_result }))
    : await withResolvedSubmittingSessionAttachments(deps, projectId, input.attachments, async (attachments) => {
        requestSignal?.throwIfAborted();
        const getSender = () => resolveMessageSender(deps, projectId, input.source, caller.workbenchOrigin());
        return createSessionScheduler(deps).createSession({
          projectId,
          workspaceId,
          sessionId: caller.reservedSessionId,
          submission,
          title: input.title,
          agentId,
          prompt: input.prompt ?? "",
          sender: await (fromExtension ? read(getSender) : getSender()),
          attachments,
          attachmentRefs: input.attachments,
          model,
          params,
          originalSessionId: input.original_session_id,
          cwd: cwd ?? undefined,
          anchors: input.anchors,
          signal: requestSignal,
          onCreated,
        });
      }).then((session) => ({ session, operationResult: undefined }));

  if (caller.submission) scheduleAdmittedSessionDispatch(deps);
  if (fromExtension) await recordCreation(creation.session);
  return creation;
};
