import { createRoute, z } from "@hono/zod-openapi";
import { nativeSessionListSchema, nativeSessionPageSchema } from "pst-api-contracts";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { toHarnessWorkspaceContext } from "../session-workspace-context";
import { canonicalSessionId, ready } from "./import-native";
import { resolveCreateWorkspace } from "./resolve-create-workspace";

const error = { content: { "application/json": { schema: z.object({ error: z.string() }) } } };
export const listNativeRoute = createRoute({
  method: "post",
  path: "/sessions/list-native",
  tags: ["Sessions"],
  description: "List unlinked native conversations in a workspace without sending a prompt.",
  request: { body: { required: true, content: { "application/json": { schema: nativeSessionListSchema } } } },
  responses: {
    200: {
      description: "Available conversations.",
      content: { "application/json": { schema: nativeSessionPageSchema } },
    },
    400: { description: "The agent cannot provide history.", ...error },
    404: { description: "Project or workspace not found.", ...error },
    409: { description: "Workspace unavailable.", ...error },
  },
});
export const listNativeHandler =
  (deps: SessionsRouteDeps): AppRouteHandler<typeof listNativeRoute> =>
  async (c) => {
    const { projectId, workspaceId, agent, cursor } = c.req.valid("json");
    if (!(await deps.projectService.get(projectId))) return c.json({ error: "Project not found." }, 404);
    const resolved = await resolveCreateWorkspace(deps, projectId, workspaceId);
    if (resolved.error) return c.json({ error: resolved.error }, resolved.status);
    const workspace = resolved.workspace!;
    if (!workspace.root_path || !ready(workspace))
      return c.json({ error: "Choose an active local workspace with the original working folder." }, 409);
    const harness = await deps.harnessRegistry.get(agent, { projectId });
    if (!harness?.supportsHistory)
      return c.json({ error: "Choose an enabled harness that supports native history." }, 400);
    if (!harness.listSessions)
      return c.json({ error: "This agent cannot list saved sessions. Paste a session ID to import it." }, 400);
    const result = await harness
      .listSessions(
        { cwd: workspace.root_path, workspace: toHarnessWorkspaceContext(workspace), cursor },
        { projectId },
      )
      .catch(() => null);
    const page = nativeSessionPageSchema.safeParse(result);
    if (!page.success)
      return c.json({ error: "Could not list sessions. Check the agent and local project folders." }, 400);
    const sessions = page.data.sessions.map((item) => ({
      ...item,
      agentSessionId: canonicalSessionId(item.agentSessionId),
    }));
    const linked = await deps.sessionService.linkedSessionIds(
      agent,
      sessions.map((item) => item.agentSessionId),
    );
    return c.json({ ...page.data, sessions: sessions.filter((item) => !linked.has(item.agentSessionId)) }, 200);
  };
