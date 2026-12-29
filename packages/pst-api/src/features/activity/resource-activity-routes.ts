import { OpenAPIHono } from "@hono/zod-openapi";
import { upgradeWebSocket } from "hono/bun";
import {
  activityTypingSchema,
  publishResourceActivitySchema,
  resourceActivityQuerySchema,
  resourceLinkRefSchema,
  resourceLiveMessageSchema,
} from "pst-api-contracts";
import { resourceKey } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import type { AppBindings } from "../../types";
import type { RouteDeps } from "../deps";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { resourceActivityAccess } from "./resource-activity-access";
import { createResourceActivityApi } from "./resource-activity-api";
import { createResourceChanges } from "./resource-changes";

const reference = z.object({ resource: resourceLinkRefSchema });
const entry = reference.extend({ id: z.string().min(1) });
const operations = (api: ReturnType<typeof createResourceActivityApi>) => ({
  capabilities: (raw: unknown) => api.capabilities(reference.parse(raw).resource),
  query: (raw: unknown) => api.query(resourceActivityQuerySchema.parse(raw)),
  get: (raw: unknown) => {
    const body = entry.parse(raw);
    return api.get(body.resource, body.id);
  },
  publish: (raw: unknown) => {
    const body = reference.extend({ entry: publishResourceActivitySchema }).parse(raw);
    return api.publish(body.resource, body.entry);
  },
  resolve: (raw: unknown) => {
    const body = entry.extend({ resolved: z.boolean() }).parse(raw);
    return api.resolve(body.resource, body.id, body.resolved);
  },
  handoff: (raw: unknown) => {
    const body = entry.extend({ workspaceId: z.string().optional() }).parse(raw);
    return api.handoff(body.resource, body.id, { workspaceId: body.workspaceId });
  },
  attach: (raw: unknown) => {
    const body = reference
      .extend({ key: z.string().optional(), name: z.string(), mimeType: z.string(), base64: z.string() })
      .parse(raw);
    return api.attach(body.resource, {
      key: body.key,
      name: body.name,
      mimeType: body.mimeType,
      data: Buffer.from(body.base64, "base64"),
    });
  },
  attachment: async (raw: unknown) => {
    const body = entry.parse(raw);
    const file = await api.readAttachment(body.resource, body.id);
    return { attachment: file.attachment, base64: Buffer.from(file.data).toString("base64") };
  },
});
export const createResourceActivityRoutes = (deps: ExtensionsRouteDeps & Pick<RouteDeps, "nativeDocuments">) => {
  const routes = new OpenAPIHono<AppBindings>();
  const frame = z.strictObject({
    id: z.number().int().positive(),
    token: z.uuid(),
    message: resourceLiveMessageSchema,
  });
  routes.get(
    "/projects/:projectId/resource-live",
    async (c, next) => {
      if (!c.get("invocationHuman") || c.req.header("x-pstdio-invocation-token") !== undefined)
        return c.json("unavailable", 403);
      return next();
    },
    upgradeWebSocket((c) => {
      const project = c.req.param("projectId")!;
      return {
        async onMessage({ data }, socket) {
          if (typeof data !== "string" || data.length > 4096) return socket.close(1009);
          try {
            const input = frame.safeParse(JSON.parse(data));
            if (!input.success || input.data.message.kind !== "state") return socket.close(1008);
            const { id, token, message } = input.data;
            const result = await deps.nativeDocuments.resources.publish(project, token, message);
            socket.send(JSON.stringify({ id, result }));
          } catch {
            socket.close(1008);
          }
        },
      };
    }),
  );
  routes.post("/projects/:projectId/resource-live", async (c) => {
    if (!c.get("invocationHuman") || c.req.header("x-pstdio-invocation-token") !== undefined)
      return c.json("unavailable");
    const body = z
      .strictObject({ token: z.uuid(), message: resourceLiveMessageSchema })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json("invalid");
    return c.json(
      await deps.nativeDocuments.resources.publish(c.req.param("projectId"), body.data.token, body.data.message),
    );
  });
  routes.post("/projects/:projectId/resource-changes/:operation", async (c) => {
    try {
      const api = createResourceChanges(deps, c.req.param("projectId"), c.req.raw.signal);
      const body = await c.req.json();
      switch (c.req.param("operation")) {
        case "navigation-item":
          return c.json(await api.forNavigationItem(z.string().min(1).parse(body.itemId)));
        case "query":
          return c.json(await api.query(z.array(resourceLinkRefSchema).max(50).parse(body.resources)));
        case "read":
          return c.json(await api.read(reference.parse(body).resource));
        case "acknowledge":
          return c.json(
            await api.acknowledge(
              z.string().max(16000).parse(body.receipt),
              resourceLinkRefSchema.optional().parse(body.resource),
            ),
          );
        default:
          return c.json({ error: "Unknown resource change operation." }, 404);
      }
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });
  routes.post("/projects/:projectId/activity/:operation", async (c) => {
    try {
      const raw = await c.req.json();
      if (c.req.param("operation") === "typing") {
        const { resource, signal } = reference.extend({ signal: activityTypingSchema }).parse(raw);
        const projectId = c.req.param("projectId");
        const access = await resourceActivityAccess(deps, { projectId }, resource, "comment");
        if (!access) throw new Error("Activity is not enabled on this resource.");
        await deps.nativeDocuments.typing.send(projectId, resourceKey(access.resource), signal);
        return c.json({ ok: true });
      }
      const handlers = operations(
        createResourceActivityApi(deps, {
          projectId: c.req.param("projectId"),
          sessionId: typeof raw.sourceSessionId === "string" ? raw.sourceSessionId : undefined,
        }),
      );
      const operation = c.req.param("operation");
      if (!Object.hasOwn(handlers, operation)) return c.json({ error: "Unknown Activity operation." }, 404);
      return c.json(await handlers[operation as keyof typeof handlers](raw));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });
  return routes;
};
