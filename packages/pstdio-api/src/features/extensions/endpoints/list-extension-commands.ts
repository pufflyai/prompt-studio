import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { listExtensionCommandsResponseSchema } from "pstdio-api-contracts";
import { ProjectNotFoundError } from "../../../services/extension-service";
import type { AppBindings, AppRouteHandler } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { toCommandRecord } from "../extension-command-record";
import { runtimeStaleDiagnostic } from "../project-extension-runtime-snapshot";

const errorSchema = z.object({ error: z.string() });

export const listExtensionCommandsRoute = createRoute({
  method: "get",
  path: "/projects/{projectId}/extensions/commands",
  description: "List command metadata for enabled project extensions.",
  tags: ["Extensions"],
  request: {
    params: z.object({ projectId: z.string().openapi({ description: "Project ID" }) }).strict(),
    query: z.object({
      implements: z.string().min(1).optional().openapi({
        description: "Return only commands that implement this runtime contract id.",
      }),
    }),
  },
  responses: {
    200: {
      description: "Enabled extension commands.",
      content: { "application/json": { schema: listExtensionCommandsResponseSchema } },
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const listExtensionCommandsHandler = (
  deps: ExtensionsRouteDeps,
): AppRouteHandler<typeof listExtensionCommandsRoute> => {
  const handler = async (c: Context<AppBindings>) => {
    const { projectId } = c.req.param();
    const contractId = c.req.query("implements");

    try {
      const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
      const stale = runtimeStaleDiagnostic(snapshot);
      const names = new Map(snapshot.runtime.extensions.map((extension) => [extension.id, extension.displayName]));
      const commands = contractId
        ? snapshot.runtime.commands.filter((command) => command.implements?.includes(contractId))
        : snapshot.runtime.commands;
      return c.json(
        {
          commands: commands.map((command) => toCommandRecord(command, names.get(command.extensionId))),
          extensionIds: snapshot.runtime.extensions.map((extension) => extension.id),
          translations: snapshot.runtime.translations,
          diagnostics: stale ? [...snapshot.runtime.diagnostics, stale] : snapshot.runtime.diagnostics,
        },
        200,
      );
    } catch (error) {
      if (error instanceof ProjectNotFoundError) return c.json({ error: error.message }, 404);
      throw error;
    }
  };

  return handler as AppRouteHandler<typeof listExtensionCommandsRoute>;
};
