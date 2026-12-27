import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { commandExecuteBodySchema, resourceLinkRefSchema } from "pst-api-contracts";
import { sessionLogger } from "../../../lib/logger";
import type { AppBindings, AppRouteHandler } from "../../../types";
import { streamResourceActivity } from "../../activity/resource-activity-stream";
import { streamResourceLive } from "../../activity/resource-live-stream";
import type { RouteDeps } from "../../deps";
import { prepareCommandSubscription } from "../../extensions/command-stream-subscription";
import type { ExtensionsRouteDeps } from "../../extensions/deps";
import { resolveHttpCommandAuthority } from "../../invocation-authority/http";
import { streamNativeDocumentEvents } from "../../native-documents/shared-stream";
import { streamTextEditingEvents } from "../../text-editing/shared-stream";
import { streamWorkspaceChanges } from "../../workspaces/workspace-change-stream";
import type { SessionsRouteDeps } from "../deps";
import { notFoundResponseSchema } from "../dto";
import type { SessionEventSink, SessionStreamConnections } from "../session-stream-connections";
import { streamSession } from "./stream-session";

// Bun closes connections that stay quiet for 20 seconds.
const HEARTBEAT_MS = 8_000;

export const openSessionStreamHandler = (connections: SessionStreamConnections) => (c: Context<AppBindings>) =>
  streamSSE(c, async (stream) => {
    const connectionId = connections.open(stream);
    await stream.writeSSE({ event: "connected", data: JSON.stringify({ connection_id: connectionId }) });
    while (!stream.aborted) {
      await stream.sleep(HEARTBEAT_MS);
      await stream.writeSSE({ event: "heartbeat", data: JSON.stringify({ timestamp: Date.now() }) });
    }
  });

const connectionParamsSchema = z
  .object({ connectionId: z.string().openapi({ description: "Session stream connection ID" }) })
  .strict();

export const subscribeSessionStreamRoute = createRoute({
  method: "post",
  path: "/session-stream/{connectionId}/subscriptions",
  description: "Subscribe to session, command, or native text events on the shared client stream.",
  tags: ["Sessions"],
  request: {
    params: connectionParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: z.union([
            z
              .object({
                subscription_id: z.string().min(1),
                workspace_files: z.object({ project_id: z.string().min(1), workspace_id: z.string().min(1) }).strict(),
              })
              .strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                resource_live: z.strictObject({
                  project_id: z.string().min(1),
                  resource: resourceLinkRefSchema,
                  visible: z.literal(true),
                }),
              })
              .strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                resource_activity: z
                  .object({ project_id: z.string().min(1), resource: resourceLinkRefSchema })
                  .strict(),
              })
              .strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                workspace_diff: z.object({ project_id: z.string().min(1), workspace_id: z.string().min(1) }).strict(),
              })
              .strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                native_document: z
                  .object({
                    project_id: z.string().min(1),
                    document_key: z.string().regex(/^[a-f0-9]{64}$/),
                    room_id: z.uuid(),
                  })
                  .strict(),
              })
              .strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                text_editing: z.object({ project_id: z.string().min(1), token: z.uuid() }).strict(),
              })
              .strict(),
            z.object({ subscription_id: z.string().min(1), retain_session_id: z.string().min(1) }).strict(),
            z.object({ subscription_id: z.string().min(1), session_id: z.string().min(1) }).strict(),
            z
              .object({
                subscription_id: z.string().min(1),
                command: z
                  .object({
                    project_id: z.string().min(1),
                    command_id: z.string().min(1),
                    body: commandExecuteBodySchema,
                  })
                  .strict(),
              })
              .strict(),
          ]),
        },
      },
    },
  },
  responses: {
    204: { description: "Subscription started." },
    409: {
      description: "Command is not streamable.",
      content: { "application/json": { schema: z.object({ error: z.string(), code: z.string() }) } },
    },
    404: {
      description: "Session stream not found.",
      content: { "application/json": { schema: notFoundResponseSchema.extend({ code: z.string().optional() }) } },
    },
  },
});

const subscriptionResponse = (c: Context<AppBindings>, connectionId: string, started: boolean) => {
  if (!started)
    return c.json({ error: `Session stream not found: ${connectionId}`, code: "SESSION_STREAM_NOT_FOUND" }, 404);
  return c.body(null, 204);
};

const retainSessionSubscription = (deps: SessionsRouteDeps, sessionId: string) => async (sink: SessionEventSink) => {
  const release = deps.harnessRegistry.retainSession(sessionId);
  try {
    await new Promise<void>((resolve) => {
      if (sink.aborted) resolve();
      else sink.onAbort(resolve);
    });
  } finally {
    release();
  }
};

const liveSubscription = (
  c: Context<AppBindings>,
  deps: ExtensionsRouteDeps & Pick<RouteDeps, "nativeDocuments">,
  input: Parameters<typeof streamResourceLive>[1],
) => {
  const owner = c.get("invocationHuman") && c.req.header("x-pstdio-invocation-token") === undefined;
  return (sink: SessionEventSink) => (owner ? streamResourceLive(deps, input, sink) : sink.write("end", {}));
};
export const subscribeSessionStreamHandler = (
  deps: SessionsRouteDeps & ExtensionsRouteDeps & Pick<RouteDeps, "textEditing" | "nativeDocuments">,
  connections: SessionStreamConnections,
): AppRouteHandler<typeof subscribeSessionStreamRoute> => {
  return async (c) => {
    const { connectionId } = c.req.valid("param");
    const input = c.req.valid("json");
    if ("workspace_files" in input) {
      const started = connections.subscribe(connectionId, input.subscription_id, (sink) =>
        streamWorkspaceChanges(deps, input.workspace_files, sink, "files"),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("resource_live" in input) {
      const started = connections.subscribe(
        connectionId,
        input.subscription_id,
        liveSubscription(c, deps, input.resource_live),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("resource_activity" in input) {
      const started = connections.subscribe(connectionId, input.subscription_id, (sink) =>
        streamResourceActivity(deps, input.resource_activity, sink),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("workspace_diff" in input) {
      const started = connections.subscribe(connectionId, input.subscription_id, (sink) =>
        streamWorkspaceChanges(deps, input.workspace_diff, sink, "diff"),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("native_document" in input) {
      const started = connections.subscribe(connectionId, input.subscription_id, (sink) =>
        streamNativeDocumentEvents(deps.nativeDocuments, input.native_document, sink),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("text_editing" in input) {
      const started = connections.subscribe(connectionId, input.subscription_id, (sink) =>
        streamTextEditingEvents(deps.textEditing, input.text_editing, sink),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("retain_session_id" in input) {
      const session = await deps.sessionService.get(input.retain_session_id);
      if (!session)
        return c.json({ error: `Session not found: ${input.retain_session_id}`, code: "SESSION_NOT_FOUND" }, 404);
      const started = connections.subscribe(
        connectionId,
        input.subscription_id,
        retainSessionSubscription(deps, input.retain_session_id),
      );
      return subscriptionResponse(c, connectionId, started);
    }
    if ("command" in input) {
      return subscribeCommand(c, deps, connections, connectionId, input.subscription_id, input.command);
    }
    const { subscription_id, session_id } = input;
    const started = connections.subscribe(connectionId, subscription_id, (sink) =>
      streamSession(session_id, deps, sink).catch(async (err) => {
        sessionLogger.error({ err, event: "session.stream.failed", session_id }, "Session stream failed");
        await sink.write("error", { message: err instanceof Error ? err.message : String(err) });
      }),
    );
    return subscriptionResponse(c, connectionId, started);
  };
};

export const unsubscribeSessionStreamRoute = createRoute({
  method: "delete",
  path: "/session-stream/{connectionId}/subscriptions/{subscriptionId}",
  description: "Stop streaming a session on an open session stream.",
  tags: ["Sessions"],
  request: {
    params: connectionParamsSchema.extend({ subscriptionId: z.string().openapi({ description: "Subscription ID" }) }),
  },
  responses: {
    204: { description: "Subscription stopped." },
  },
});

export const unsubscribeSessionStreamHandler = (
  connections: SessionStreamConnections,
): AppRouteHandler<typeof unsubscribeSessionStreamRoute> => {
  return async (c) => {
    const { connectionId, subscriptionId } = c.req.valid("param");
    connections.unsubscribe(connectionId, subscriptionId);
    return c.body(null, 204);
  };
};

const subscribeCommand = async (
  c: Context<AppBindings>,
  deps: ExtensionsRouteDeps,
  connections: SessionStreamConnections,
  connectionId: string,
  id: string,
  command: Parameters<typeof prepareCommandSubscription>[1],
) => {
  const { authority, signal } = resolveHttpCommandAuthority(deps, c, command.project_id);
  const prepared = await prepareCommandSubscription(deps, command, authority, signal);
  if ("error" in prepared) return c.json({ error: prepared.error, code: prepared.code }, prepared.status);
  return subscriptionResponse(c, connectionId, connections.subscribe(connectionId, id, prepared.run));
};
