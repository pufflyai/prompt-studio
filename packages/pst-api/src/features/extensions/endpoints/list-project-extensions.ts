import { createRoute, z } from "@hono/zod-openapi";
import { registryListProjectExtensionsResponseSchema } from "pstdio-api-contracts";
import { ProjectNotFoundError } from "../../../services/extension-service";
import type { AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { listProjectExtensionInventory } from "../project-extension-inventory";

const errorSchema = z.object({ error: z.string() });

export const listProjectExtensionsRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions",
  description: "List every extension instance attached to a project, including disabled ones.",
  tags: ["Extensions"],
  request: {
    params: z.object({ projectId: z.string().openapi({ description: "Project ID" }) }).strict(),
    query: z.object({ installedOnly: z.enum(["true", "false"]).optional() }),
  },
  responses: {
    200: {
      description: "Project extension instances.",
      content: { "application/json": { schema: registryListProjectExtensionsResponseSchema } },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const listProjectExtensionsHandler = (
  deps: ExtensionsRouteDeps,
): AppRouteHandler<typeof listProjectExtensionsRoute> => {
  return async (c) => {
    const { projectId } = c.req.valid("param");
    try {
      c.header("vary", "x-pstdio-catalog-origins");
      return c.json(
        await listProjectExtensionInventory(
          deps,
          projectId,
          c.req.raw.signal,
          c.req.header("x-pstdio-catalog-origins") === "registry",
          c.req.valid("query").installedOnly === "true",
        ),
        200,
      );
    } catch (error) {
      if (error instanceof ProjectNotFoundError) return c.json({ error: error.message }, 404);
      throw error;
    }
  };
};
