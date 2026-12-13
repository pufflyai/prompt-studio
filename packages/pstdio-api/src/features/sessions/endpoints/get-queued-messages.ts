import { createRoute, z } from "@hono/zod-openapi";
import { sessionQueuedMessagesResponseSchema } from "pstdio-api-contracts";
import { createReadBoundary } from "pstdio-extensions";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { notFoundResponseSchema } from "../dto";
import { pendingQueuedRequests } from "../pending-queued-requests";
import { queuedMessagesFromRequests } from "../queued-session-messages";
import { remoteSessionAction } from "../remote-session-action";

export const getQueuedMessagesRoute = createRoute({
  method: "get",
  path: "/sessions/{id}/queued-messages",
  tags: ["Sessions"],
  description: "Get pending queued prompts without loading conversation history.",
  request: { params: z.object({ id: z.string() }).strict() },
  responses: {
    200: {
      description: "Pending queued prompts.",
      content: { "application/json": { schema: sessionQueuedMessagesResponseSchema } },
    },
    400: {
      description: "Remote device unavailable.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
    404: { description: "Session not found.", content: { "application/json": { schema: notFoundResponseSchema } } },
  },
});
export const getQueuedMessagesHandler =
  (deps: SessionsRouteDeps): AppRouteHandler<typeof getQueuedMessagesRoute> =>
  async (c) => {
    const { id } = c.req.valid("param");
    const signal = c.req.raw.signal;
    const read = createReadBoundary(signal);
    const session = await read(() => deps.sessionService.get(id));
    if (!session) {
      const forwarded = await remoteSessionAction(
        getQueuedMessagesRoute,
        deps,
        id,
        { type: "session.queuedMessages", id },
        signal,
      );
      if (forwarded instanceof Response && forwarded.ok) return forwarded;
      const shared = await read(() => deps.personalHistoryService.queuedMessages(id, undefined, { signal }));
      if (shared) return c.json(shared, 200);
      return c.json({ error: `Session not found: ${id}` }, 404);
    }
    const queue = await read(() => pendingQueuedRequests(deps, id));
    const projectId = session.project_id;
    const messages = projectId ? await read(() => queuedMessagesFromRequests(deps, projectId, id, queue.requests)) : [];
    return c.json({ messages, queue }, 200);
  };
