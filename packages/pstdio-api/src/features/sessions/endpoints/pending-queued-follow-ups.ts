import { createRoute, z } from "@hono/zod-openapi";
import {
  combineQueuedFollowUpsInputSchema,
  pendingQueuedFollowUpsResponseSchema,
  queuedFollowUpUpdateResponseSchema,
} from "pstdio-api-contracts";
import { createReadBoundary } from "pstdio-extensions";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { pendingQueuedRequests } from "../pending-queued-requests";
import { combineQueuedRequests, QueuedRequestConflict } from "../queued-request-operations";
import { remoteSessionAction } from "../remote-session-action";
import { SessionAttachmentError } from "../session-attachments";
import { queuedFollowUpParamsSchema, queueErrorResponses } from "./queued-follow-ups";

export const pendingQueuedFollowUpsRoute = createRoute({
  method: "get",
  path: "/sessions/{id}/queued-follow-ups",
  tags: ["Sessions"],
  request: { params: z.object({ id: z.string() }).strict(), query: z.object({}).strict() },
  responses: {
    200: {
      description: "Complete pending queued requests.",
      content: { "application/json": { schema: pendingQueuedFollowUpsResponseSchema } },
    },
    ...queueErrorResponses,
  },
});
export const combineQueuedFollowUpsRoute = createRoute({
  method: "post",
  path: "/sessions/{id}/queued-follow-ups/{queuePosition}/combine",
  tags: ["Sessions"],
  request: {
    params: queuedFollowUpParamsSchema,
    query: z.object({}).strict(),
    body: { content: { "application/json": { schema: combineQueuedFollowUpsInputSchema } } },
  },
  responses: {
    200: {
      description: "Combined queued request.",
      content: { "application/json": { schema: queuedFollowUpUpdateResponseSchema } },
    },
    ...queueErrorResponses,
  },
});
export const pendingQueuedFollowUpsHandler =
  (deps: SessionsRouteDeps): AppRouteHandler<typeof pendingQueuedFollowUpsRoute> =>
  async (c) => {
    const { id } = c.req.valid("param");
    const signal = c.req.raw.signal;
    const read = createReadBoundary(signal);
    if (!(await read(() => deps.sessionService.get(id)))) {
      const forwarded = await remoteSessionAction(
        pendingQueuedFollowUpsRoute,
        deps,
        id,
        { type: "session.queuedFollowUps", id },
        signal,
      );
      if (forwarded instanceof Response && forwarded.ok) return forwarded;
      const shared = await read(() => deps.personalHistoryService.queuedMessages(id, undefined, { signal }));
      return shared ? c.json(shared.queue, 200) : c.json({ error: "Session not found." }, 404);
    }
    return c.json(await read(() => pendingQueuedRequests(deps, id)), 200);
  };
export const combineQueuedFollowUpsHandler =
  (deps: SessionsRouteDeps): AppRouteHandler<typeof combineQueuedFollowUpsRoute> =>
  async (c) => {
    const { id, queuePosition } = c.req.valid("param");
    const input = c.req.valid("json");
    if (!(await deps.sessionService.get(id))) {
      const forwarded = await remoteSessionAction(
        combineQueuedFollowUpsRoute,
        deps,
        id,
        { type: "session.queueCombine", id, queuePosition, input },
        c.req.raw.signal,
      );
      return forwarded ?? c.json({ error: `Session not found: ${id}` }, 404);
    }
    try {
      return c.json({ ok: true as const, request: await combineQueuedRequests(deps, id, queuePosition, input) }, 200);
    } catch (error) {
      if (error instanceof QueuedRequestConflict) return c.json({ error: error.message }, 409);
      if (error instanceof SessionAttachmentError) return c.json({ error: error.message }, 400);
      throw error;
    }
  };
