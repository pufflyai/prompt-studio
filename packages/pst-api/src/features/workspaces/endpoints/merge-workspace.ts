import { createRoute, z } from "@hono/zod-openapi";
import { mergeWorkspaceInputSchema, mergeWorkspaceResponseSchema } from "pstdio-api-contracts";
import type { AppRouteHandler } from "../../../types";
import type { WorkspaceMergeRouteDeps } from "../deps";
import { mergeWorkspace, resumeWorkspaceMerge } from "../workspace-merge";

const errorContent = { "application/json": { schema: z.object({ error: z.string() }) } };

export const mergeWorkspaceRoute = createRoute({
  method: "post",
  path: "/workspaces/{id}/merge",
  description: "Squash-merge a local Git workspace or resume cleanup or event delivery for a verified merge commit.",
  tags: ["Workspaces"],
  request: {
    params: z.object({ id: z.string() }).strict(),
    body: { content: { "application/json": { schema: mergeWorkspaceInputSchema } } },
  },
  responses: {
    200: {
      description: "Merge committed, with independent cleanup and event delivery outcomes.",
      content: { "application/json": { schema: mergeWorkspaceResponseSchema } },
    },
    404: { description: "Workspace not found.", content: errorContent },
    409: {
      description: "Workspace cannot be merged or merge completion could not be verified.",
      content: errorContent,
    },
  },
});

export const mergeWorkspaceHandler =
  (deps: WorkspaceMergeRouteDeps): AppRouteHandler<typeof mergeWorkspaceRoute> =>
  async (c) => {
    const { id } = c.req.valid("param");
    const { deleteAfter, replayCommit, cleanupCommit } = c.req.valid("json");
    const workspace = await deps.workspaceService.get(id);
    const committed = replayCommit ?? cleanupCommit;
    if (!workspace || (workspace.deleted_at && !committed)) return c.json({ error: `Workspace not found: ${id}` }, 404);
    try {
      const result = await deps.projectService.work.run(workspace.project_id, () =>
        committed
          ? resumeWorkspaceMerge(deps, workspace, committed, cleanupCommit ? "cleanup" : "event")
          : mergeWorkspace(deps, workspace, deleteAfter === true),
      );
      return c.json(result, 200);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 409);
    }
  };
