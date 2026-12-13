import { createRoute, z } from "@hono/zod-openapi";
import { createReadBoundary } from "pstdio-extensions";
import type { HistoryWorkspaceReads } from "../../../services/personal-history/workspace-reads";
import type { AppRouteHandler } from "../../../types";
import { projectQueryFields, projectQueryMessage, validProjectQuery } from "../../project-query";
import type { WorkspacesRouteDeps } from "../deps";
import { notFoundResponseSchema, workspaceResponseSchema } from "../dto";
import { toExtensionWorkspace } from "../extension-workspace";

const getWorkspaceQuerySchema = z
  .object({
    ...projectQueryFields,
    shorthand: z.string(),
  })
  .strict()
  .refine(validProjectQuery, { message: projectQueryMessage });

export const getWorkspaceRoute = createRoute({
  method: "get",
  path: "/workspaces/by-shorthand",
  description: "Get a workspace by shorthand.",
  tags: ["Workspaces"],
  request: {
    query: getWorkspaceQuerySchema,
  },
  responses: {
    200: {
      description: "Workspace found.",
      content: { "application/json": { schema: workspaceResponseSchema } },
    },
    404: {
      description: "Workspace not found.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

export const getWorkspaceHandler = (deps: {
  workspaceService: {
    getByShorthand(
      projectId: string,
      shorthand: string,
    ): Promise<Awaited<ReturnType<WorkspacesRouteDeps["workspaceService"]["getByShorthand"]>> | null | undefined>;
  };
  personalHistoryService: Pick<HistoryWorkspaceReads, "getWorkspaceByShorthand">;
}): AppRouteHandler<typeof getWorkspaceRoute> => {
  return async (c) => {
    const { projectId, project_id, shorthand } = c.req.valid("query");
    const scope = (projectId ?? project_id)!;
    const signal = c.req.raw.signal;
    const read = createReadBoundary(signal);
    const workspace =
      (await read(() => deps.workspaceService.getByShorthand(scope, shorthand))) ??
      (await read(() => deps.personalHistoryService.getWorkspaceByShorthand(scope, shorthand, { signal })));

    if (!workspace) {
      return c.json({ error: `Workspace not found: ${shorthand}` }, 404);
    }

    return c.json({ ...workspace, ...toExtensionWorkspace(workspace) }, 200);
  };
};
