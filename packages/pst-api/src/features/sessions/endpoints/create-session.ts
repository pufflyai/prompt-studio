import { createRoute, z } from "@hono/zod-openapi";
import { sessionCreateResponseSchema, type WorkbenchOrigin } from "pstdio-api-contracts";
import { CreationIdConflict } from "../../../services/creation-id";
import type { AppRouteHandler } from "../../../types";
import {
  createLocalSession,
  SessionAgentSelectionError,
  SessionProjectFolderRequiredError,
} from "../create-local-session";
import type { SessionsRouteDeps } from "../deps";
import { createSessionBodySchema } from "../dto";
import { HarnessParamError } from "../harness-params";
import { remoteSessionCreation } from "../remote-session-creation";
import { SessionAttachmentError } from "../session-attachments";
import { HarnessOperationError } from "../session-harness-commands";
import { toSessionResponse } from "../session-response";
import { resolveCreateWorkspace } from "./resolve-create-workspace";

export const createSessionRoute = createRoute({
  method: "post",
  path: "/sessions",
  description: "Create a session. Start the agent when a prompt or attachments are provided.",
  tags: ["Sessions"],
  request: {
    query: z.object({}).strict(),
    body: {
      content: { "application/json": { schema: createSessionBodySchema } },
    },
  },
  responses: {
    201: {
      description: "Session created.",
      content: { "application/json": { schema: sessionCreateResponseSchema } },
    },
    400: {
      description: "No default agent is configured.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    404: {
      description: "Project or workspace not found.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    409: {
      description: "Conflicting native work, or the project's folder is not on this device.",
      content: { "application/json": { schema: z.object({ error: z.string(), code: z.string().optional() }) } },
    },
  },
});

const creationFailure = (error: unknown) => {
  if (error instanceof CreationIdConflict || error instanceof SessionProjectFolderRequiredError)
    return { body: { error: error.message, code: error.code }, status: 409 as const };
  if (error instanceof HarnessOperationError) return { body: { error: error.message }, status: error.status };
  if (
    error instanceof SessionAgentSelectionError ||
    error instanceof HarnessParamError ||
    error instanceof SessionAttachmentError
  )
    return { body: { error: error.message }, status: 400 as const };
  return undefined;
};

export const createSessionHandler = (
  deps: SessionsRouteDeps,
  originFor?: (request: Request) => WorkbenchOrigin | undefined,
): AppRouteHandler<typeof createSessionRoute> => {
  return async (c) => {
    const input = c.req.valid("json");
    const forwarded = await remoteSessionCreation(createSessionRoute, deps.accountService, input, c.req.raw.signal);
    if (forwarded) return forwarded;

    const project = await deps.projectService.get(input.project_id);
    if (!project) {
      return c.json({ error: `Project not found: ${input.project_id}` }, 404);
    }

    const resolved = await resolveCreateWorkspace(deps, input.project_id, input.workspace_id);
    if (resolved.error) return c.json({ error: resolved.error }, resolved.status);

    const workspace = resolved.workspace!;
    try {
      const { session, operationResult } = await createLocalSession(deps, { project, workspace }, input, {
        kind: "http",
        signal: c.req.raw.signal,
        workbenchOrigin: () => originFor?.(c.req.raw),
      });
      return c.json(
        {
          ...session,
          ...toSessionResponse(session, workspace.id),
          ...(input.operation ? { operationResult } : {}),
        },
        201,
      );
    } catch (error) {
      const failure = creationFailure(error);
      if (failure) return c.json(failure.body, failure.status);
      throw error;
    }
  };
};
