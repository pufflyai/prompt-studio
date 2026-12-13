import { createRoute, z } from "@hono/zod-openapi";
import { extensionSessionSchema } from "pstdio-api-contracts";
import { createReadBoundary } from "pstdio-extensions";
import type { HistorySessionReads } from "../../../services/personal-history/session-reads";
import { readSessionExit } from "../../../services/session-exit";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { notFoundResponseSchema, sessionResponseSchema } from "../dto";
import { toSessionResponse } from "../session-response";

export const getSessionRoute = createRoute({
  method: "get",
  path: "/sessions/{id}",
  description: "Get a session by ID.",
  tags: ["Sessions"],
  request: {
    query: z.object({}).strict(),
    params: z
      .object({
        id: z.string().openapi({ description: "Session ID" }),
      })
      .strict(),
  },
  responses: {
    200: {
      description: "Session found.",
      content: { "application/json": { schema: sessionResponseSchema.extend(extensionSessionSchema.shape) } },
    },
    404: {
      description: "Session not found.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

export const getSessionHandler = (deps: {
  sessionService: Pick<SessionsRouteDeps["sessionService"], "get">;
  personalHistoryService: Pick<HistorySessionReads, "getSession">;
  workspaceSessionService: Pick<SessionsRouteDeps["workspaceSessionService"], "getWorkspaceBySessionId">;
  activityEventsService: Parameters<typeof readSessionExit>[0];
}): AppRouteHandler<typeof getSessionRoute> => {
  return async (c) => {
    const { id } = c.req.valid("param");
    const signal = c.req.raw.signal;
    const read = createReadBoundary(signal);
    const session = await read(() => deps.sessionService.get(id));

    if (!session) {
      const personal = await read(() => deps.personalHistoryService.getSession(id, undefined, { signal }));
      if (personal)
        return c.json({ ...toSessionResponse(personal, personal.workspace_id), lastExit: null, last_exit: null }, 200);
      return c.json({ error: `Session not found: ${id}` }, 404);
    }

    const workspace = await read(() => deps.workspaceSessionService.getWorkspaceBySessionId(id));
    const projectId = session.project_id;
    const lastExit = projectId
      ? await read(() => readSessionExit(deps.activityEventsService, { ...session, project_id: projectId }))
      : null;
    const workspaceId = workspace?.project_id === session.project_id ? workspace.id : null;
    return c.json(
      {
        ...session,
        ...toSessionResponse(session, workspaceId),
        lastExit,
        last_exit: lastExit,
      },
      200,
    );
  };
};
