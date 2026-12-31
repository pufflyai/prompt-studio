import { createRoute, z } from "@hono/zod-openapi";
import {
  nativeSessionImportSchema,
  normalizeMessageResults,
  type SessionMessage,
  sessionCreateResponseSchema,
  sessionMessageSchema,
} from "pst-api-contracts";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { messageUsage } from "../session-messages";
import { toSessionResponse } from "../session-response";
import { withSchedulingLock } from "../session-scheduler-internals";
import { toHarnessWorkspaceContext } from "../session-workspace-context";
import { resolveCreateWorkspace } from "./resolve-create-workspace";

const error = { content: { "application/json": { schema: z.object({ error: z.string() }) } } };
export const importNativeRoute = createRoute({
  method: "post",
  path: "/sessions/import-native",
  tags: ["Sessions"],
  description: "Import history and resume the original native conversation on the next follow-up.",
  request: { body: { required: true, content: { "application/json": { schema: nativeSessionImportSchema } } } },
  responses: {
    201: { description: "Imported session.", content: { "application/json": { schema: sessionCreateResponseSchema } } },
    400: { description: "Invalid harness or native session.", ...error },
    404: { description: "Project, workspace or conversation not found.", ...error },
    409: { description: "Workspace unavailable or conversation already linked.", ...error },
  },
});

type Workspace = NonNullable<Awaited<ReturnType<SessionsRouteDeps["workspaceService"]["get"]>>>;
export const ready = (workspace: Workspace) =>
  workspace.execution_kind === "local" &&
  !workspace.archived &&
  !workspace.deleted_at &&
  !workspace.initializing &&
  !workspace.provider_operation_kind &&
  !workspace.setup_error &&
  (!workspace.provider_state || workspace.provider_state === "ready");

const sameWorkspace = (current: Workspace | null | undefined, original: Workspace) =>
  current && ready(current) && current.root_path === original.root_path && current.project_id === original.project_id;

const historyTitle = (messages: SessionMessage[]) => {
  const first = messages.find((message) => message.role === "user")?.parts.find((part) => part.type === "text");
  return first?.text.trim().replace(/\s+/g, " ").slice(0, 80) || "Imported conversation";
};

export const canonicalSessionId = (id: string) => (z.guid().safeParse(id).success ? id.toLowerCase() : id);

const prepareCheckpoint = (history: SessionMessage[]) => {
  if (!sessionMessageSchema.array().safeParse(history).success) return null;
  const messages = history.map(normalizeMessageResults);
  const data = Buffer.from(JSON.stringify(messages));
  if (!sessionMessageSchema.array().safeParse(JSON.parse(data.toString("utf8"))).success) return null;
  return { messages, data };
};

const duplicate = "This conversation already has a Prompt Studio session.";
export const importNativeHandler =
  (deps: SessionsRouteDeps): AppRouteHandler<typeof importNativeRoute> =>
  async (c) => {
    const { projectId, workspaceId, agent, agentSessionId: nativeId, title } = c.req.valid("json");
    const agentSessionId = canonicalSessionId(nativeId);
    if (!(await deps.projectService.get(projectId))) return c.json({ error: "Project not found." }, 404);
    const resolved = await resolveCreateWorkspace(deps, projectId, workspaceId);
    if (resolved.error) return c.json({ error: resolved.error }, resolved.status);
    const workspace = resolved.workspace!;
    const cwd = workspace.root_path;
    if (!cwd || !ready(workspace))
      return c.json({ error: "Choose an active local workspace with the original working folder." }, 409);
    const harness = await deps.harnessRegistry.get(agent, { projectId });
    if (!harness?.supportsHistory)
      return c.json({ error: "Choose an enabled harness that supports native history." }, 400);

    if (await deps.sessionService.hasAgentSession(agent, agentSessionId)) return c.json({ error: duplicate }, 409);
    const history = await harness
      .getMessages({ agentSessionId, cwd, workspace: toHarnessWorkspaceContext(workspace) }, { projectId })
      .catch(() => null);
    if (!history)
      return c.json(
        { error: "Could not read the conversation. Check the harness, session ID and working folder." },
        400,
      );
    if (!history.length) return c.json({ error: "No conversation history found for this session." }, 404);
    const checkpoint = prepareCheckpoint(history);
    if (!checkpoint) return c.json({ error: "The harness returned unreadable conversation history." }, 400);
    const { messages, data } = checkpoint;
    const result = await saveConversation(
      deps,
      workspace,
      { projectId, agent, agentSessionId, cwd, title: title ?? historyTitle(messages) },
      messages,
      data,
    );
    if ("error" in result) return c.json({ error: result.error }, 409);
    return c.json(toSessionResponse(result.session, workspace.id), 201);
  };

const saveConversation = async (
  deps: SessionsRouteDeps,
  workspace: Workspace,
  input: { projectId: string; agent: string; agentSessionId: string; cwd: string; title: string },
  messages: SessionMessage[],
  data: Buffer,
) => {
  const { projectId, agent, agentSessionId, cwd, title } = input;
  const usage = messageUsage(messages);
  const file = await deps.fileService.upload({
    project_id: projectId,
    file_name: "session-messages.json",
    file_kind: "session_messages",
    mime_type: "application/json",
    data,
  });
  const id = crypto.randomUUID();
  const commit = async () => {
    if (await deps.sessionService.hasAgentSession(agent, agentSessionId)) return { error: duplicate };
    const current = await deps.workspaceService.get(workspace.id);
    if (!sameWorkspace(current, workspace)) return { error: "The workspace changed during import." };
    const now = new Date().toISOString();
    return deps.sessionService.importHistorical({
      workspaceId: workspace.id,
      nativeSessionId: agentSessionId,
      record: {
        id,
        project_id: projectId,
        title,
        agent,
        cwd,
        status: "completed",
        archived: false,
        session_file_id: file.id,
        agent_session_id: null,
        usage_json: usage,
        last_selected_model: null,
        params_json: null,
        original_session_id: null,
        change_positions: null,
        last_request_started: null,
        last_request_ended: null,
        created_at: now,
        updated_at: now,
      },
    });
  };
  let committed = false;
  try {
    // Keep native reads and checkpoint writes outside the scheduler lock.
    const result = await withSchedulingLock(commit);
    if ("error" in result) return result;
    committed = result.created;
    return result;
  } finally {
    // A notification may fail after the database transaction committed.
    if (!committed && (await deps.sessionService.get(id))?.session_file_id !== file.id)
      await deps.fileService.discardUpload(projectId, file.id);
  }
};
