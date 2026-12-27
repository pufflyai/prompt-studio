import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  type CommandExecuteBody,
  commandExecuteBodySchema,
  createCommandExecutionResultSchema,
} from "pst-api-contracts";
import { ProjectNotFoundError } from "../../../services/extension-service";
import type { AppBindings, AppRouteHandler } from "../../../types";
import { resolveHttpCommandAuthority } from "../../invocation-authority/http";
import type { ExtensionsRouteDeps } from "../deps";
import {
  CommandWorkspaceNotFoundError,
  ExtensionCommandNotFoundError,
  executeProjectExtensionCommand,
} from "../execute-project-extension-command";

export { resolveCommandWorkspaceDir } from "../execute-project-extension-command";

// OpenAPI owns schema references; the shared builder keeps HTTP validation identical to the kernel.
const responseSchema = createCommandExecutionResultSchema(z.json().openapi("CommandJsonValue"));

const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  commandId: z.string().optional(),
});

export const executeExtensionCommandRoute = createRoute({
  method: "post",
  path: "/projects/{projectId}/extensions/commands/{commandId}/execute",
  description: "Execute a command from an enabled project extension.",
  tags: ["Extensions"],
  request: {
    params: z
      .object({
        commandId: z.string().openapi({ description: "Extension command ID" }),
        projectId: z.string().openapi({ description: "Project ID" }),
      })
      .strict(),
    body: {
      content: { "application/json": { schema: commandExecuteBodySchema } },
    },
  },
  responses: {
    200: {
      description: "Command executed.",
      content: { "application/json": { schema: responseSchema } },
    },
    404: {
      description: "Project or command not found.",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const executeExtensionCommandHandler = (
  deps: ExtensionsRouteDeps,
): AppRouteHandler<typeof executeExtensionCommandRoute> => {
  const handler = async (c: Context<AppBindings>) => {
    const { commandId, projectId } = c.req.param();
    const body = (await c.req.json()) as CommandExecuteBody;
    const { authority, signal } = resolveHttpCommandAuthority(deps, c, projectId, body.ownerConfirmed === true);

    try {
      const response = await executeProjectExtensionCommand(deps, {
        projectId,
        commandId,
        body,
        authority,
        ownerBrowser: Boolean(c.get("invocationHuman") && c.req.header("x-pstdio-invocation-token") === undefined),
        authoritySignal: signal,
        signal: signal ? AbortSignal.any([c.req.raw.signal, signal]) : c.req.raw.signal,
      });
      return c.body(JSON.stringify(response), 200, { "Content-Type": "application/json" });
    } catch (error) {
      if (error instanceof ProjectNotFoundError) return c.json({ error: error.message }, 404);
      if (error instanceof ExtensionCommandNotFoundError) {
        return c.json({ error: error.message, code: "command_not_found", commandId: error.commandId }, 404);
      }
      if (error instanceof CommandWorkspaceNotFoundError) {
        return c.json({ error: error.message, code: "workspace_not_found" }, 404);
      }
      throw error;
    }
  };

  // ADR 0126 isolates Hono's recursive JSON response type limit at this boundary.
  return handler as unknown as AppRouteHandler<typeof executeExtensionCommandRoute>;
};
