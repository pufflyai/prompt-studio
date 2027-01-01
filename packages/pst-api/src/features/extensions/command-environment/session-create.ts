import type { ExtensionSessionsApi } from "pst-api-contracts/extension-kernel";
import { createLocalSession, SessionCreateRefused } from "../../sessions/create-local-session";
import { createSessionBodySchema } from "../../sessions/dto";
import { toExtensionSession } from "../../sessions/extension-session";
import { profilePrompt } from "../../sessions/profile-prompt";
import type { ExtensionsRouteDeps } from "../deps";
import { resolveHarnessInput } from "./prompt";
import { createSessionAccess, type SessionApiScope } from "./session-access";
import { createRemoteSession } from "./session-remote";

export const createScopedSession = async (
  deps: ExtensionsRouteDeps,
  input: SessionApiScope,
  sessionInput: Parameters<ExtensionSessionsApi["create"]>[0],
) => {
  const { read, requireProjectSession, requireProjectWorkspace } = createSessionAccess(deps, input);

  input.signal?.throwIfAborted();
  if (sessionInput.prompt && !sessionInput.operation) {
    sessionInput = { ...sessionInput, prompt: profilePrompt(sessionInput.prompt, sessionInput.harness?.instructions) };
  }
  const remote = await createRemoteSession(deps, input, sessionInput);
  if (remote) return remote;
  createSessionBodySchema.parse({
    project_id: input.projectId,
    title: sessionInput.title,
    prompt: sessionInput.prompt,
    operation: sessionInput.operation,
    attachments: sessionInput.attachments,
  });
  const workspace = sessionInput.workspaceId
    ? await requireProjectWorkspace(sessionInput.workspaceId)
    : await read(() => deps.workspaceService.getDefault(input.projectId));
  if (!workspace) throw new SessionCreateRefused("Attach a workspace before starting a session.");
  if (sessionInput.originalSessionId) await read(() => requireProjectSession(sessionInput.originalSessionId!));
  const project = await deps.projectService.get(input.projectId);
  if (!project) throw new Error(`Project not found: ${input.projectId}`);

  const { session, operationResult } = await createLocalSession(
    deps,
    { project, workspace },
    {
      ...resolveHarnessInput(sessionInput.harness),
      title: sessionInput.title,
      prompt: sessionInput.prompt,
      operation: sessionInput.operation,
      original_session_id: sessionInput.originalSessionId,
      anchors: sessionInput.anchors,
      attachments: sessionInput.attachments,
      source: sessionInput.source,
    },
    { kind: "extension", signal: input.signal, workbenchOrigin: () => input.workbenchOrigin },
  );
  return {
    type: "session" as const,
    ...toExtensionSession(session, workspace.id),
    ...(operationResult ? { operationResult } : {}),
  };
};
