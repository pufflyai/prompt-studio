import { createRoute, z } from "@hono/zod-openapi";
import type { AppRouteHandler } from "../../../types";
import type { ProjectsRouteDeps } from "../deps";
import { notFoundResponseSchema, projectResponseSchema, toProjectResponse } from "../dto";

export const getProjectRoute = createRoute({
  method: "get",
  path: "/projects/{id}",
  description: "Get a project by ID.",
  tags: ["Projects"],
  request: {
    query: z.object({}).strict(),
    params: z
      .object({
        id: z.string().openapi({ description: "Project ID" }),
      })
      .strict(),
  },
  responses: {
    200: {
      description: "Project found.",
      content: {
        "application/json": { schema: projectResponseSchema.extend({ setupPending: z.boolean().optional() }) },
      },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

export const getProjectHandler = (deps: {
  projectService: Pick<ProjectsRouteDeps["projectService"], "get" | "isSettingUp">;
}): AppRouteHandler<typeof getProjectRoute> => {
  return async (c) => {
    const { id } = c.req.valid("param");
    const project = await deps.projectService.get(id);

    if (!project) {
      return c.json({ error: "Project not found" }, 404);
    }

    const response = toProjectResponse(project);
    return c.json(deps.projectService.isSettingUp(id) ? { ...response, setupPending: true } : response, 200);
  };
};
