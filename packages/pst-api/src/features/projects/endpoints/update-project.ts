import { createRoute, z } from "@hono/zod-openapi";
import type { AppRouteHandler } from "../../../types";
import { checkHarnesses } from "../../sessions/check-harnesses";
import type { ProjectsRouteDeps } from "../deps";
import { notFoundResponseSchema, projectResponseSchema, toProjectResponse, updateProjectBodySchema } from "../dto";

export const updateProjectRoute = createRoute({
  method: "patch",
  path: "/projects/{id}",
  description: "Update project settings such as the default agent and model.",
  tags: ["Projects"],
  request: {
    query: z.object({}).strict(),
    params: z
      .object({
        id: z.string().openapi({ description: "Project ID" }),
      })
      .strict(),
    body: {
      content: { "application/json": { schema: updateProjectBodySchema } },
    },
  },
  responses: {
    200: {
      description: "Project updated.",
      content: { "application/json": { schema: projectResponseSchema } },
    },
    400: {
      description: "Invalid harness or run options.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

export const updateProjectHandler = (deps: ProjectsRouteDeps): AppRouteHandler<typeof updateProjectRoute> => {
  return async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    if (body.default_agent_params) {
      if (!body.default_agent_id) return c.json({ error: "Choose a harness for these options." }, 400);
      if (body.default_agent_model === undefined)
        return c.json({ error: "Choose a model or pass null to use the harness default." }, 400);
      const [choice] = await checkHarnesses(deps, id, [
        {
          harnessId: body.default_agent_id,
          model: body.default_agent_model ?? undefined,
          params: body.default_agent_params,
        },
      ]);
      if (choice?.reason) return c.json({ error: choice.reason }, 400);
    }
    // The synced project info owns a cloud project's name, so other devices and new ones get the rename.
    if (body.name !== undefined && (await deps.projectService.update(id, { name: body.name })))
      await deps.projectInfoService.write(id, { name: body.name });
    const updated = await deps.projectService.setDefaults(id, {
      default_agent_id: body.default_agent_id,
      default_agent_model: body.default_agent_model,
      default_agent_params: body.default_agent_params,
    });

    if (!updated) {
      return c.json({ error: "Project not found" }, 404);
    }

    return c.json(toProjectResponse(updated), 200);
  };
};
