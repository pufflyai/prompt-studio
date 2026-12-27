import { createRoute, z } from "@hono/zod-openapi";
import type { AppRouteHandler } from "../../../types";
import type { SessionsRouteDeps } from "../deps";
import { approveBodySchema, notFoundResponseSchema } from "../dto";
import { remoteSessionAction } from "../remote-session-action";

export const approveSessionRoute = createRoute({
  method: "post",
  path: "/sessions/{id}/approve",
  description: "Respond to a tool approval request.",
  tags: ["Sessions"],
  request: {
    query: z.object({}).strict(),
    params: z.object({ id: z.string() }).strict(),
    body: {
      content: { "application/json": { schema: approveBodySchema } },
    },
  },
  responses: {
    400: {
      description: "The remote device is unavailable.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
    200: {
      description: "Approval response sent.",
      content: { "application/json": { schema: z.object({ ok: z.boolean() }) } },
    },
    404: {
      description: "Session not found or no active session.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

export const approveSessionHandler = (
  deps: SessionsRouteDeps,
  fromPersonalDevice = false,
): AppRouteHandler<typeof approveSessionRoute> => {
  return async (c) => {
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");

    const session = await deps.sessionService.get(id);
    const target = session ?? (await deps.personalHistoryService.getSession(id));
    const owner =
      fromPersonalDevice ||
      Boolean(c.get("invocationHuman") && c.req.header("x-pstdio-invocation-token") === undefined);
    if (
      target?.project_id &&
      input.decision === "approve" &&
      !(await deps.accountService.canApproveSession(target.project_id, owner, c.req.raw.signal))
    )
      return c.json({ error: "Current project access and verified owner approval are required." }, 400);
    if (!session) {
      const forwarded = await remoteSessionAction(
        approveSessionRoute,
        deps,
        id,
        { type: "session.approve", id, input },
        c.req.raw.signal,
      );
      if (forwarded) return forwarded;
      return c.json({ error: `Session not found: ${id}` }, 404);
    }

    const entry = deps.sessionService.store.get(id);
    if (!entry) {
      return c.json({ error: `No active session process for: ${id}` }, 404);
    }

    c.req.raw.signal.throwIfAborted();
    entry.approvalService.handleResponse({ id: input.id, decision: input.decision });

    return c.json({ ok: true }, 200);
  };
};
