import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { readBearer } from "../device-http";
import { type ControllerOptions, createWorkspaceController } from "./controller";
import { openWorkspacePreview, type WorkspacePreviewOrigins } from "./preview";

export interface WorkspaceGatewayOptions {
  managerOrigin: string;
  controller: ControllerOptions;
  preview?: WorkspacePreviewOrigins;
  allowLaunch: boolean;
}

const account = z.object({ accountId: identitySchema, deviceId: identitySchema, expiresAt: z.iso.datetime() });
const workspaceId = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const workspaceRead = new RegExp(
  `^/v1/workspaces/${workspaceId}(?:/(?:changes|logs|conversation(?:/open)?|previews))?$`,
);
const workspaceStop = new RegExp(`^/v1/workspaces/${workspaceId}/cancel$`);
const workspacePreview = new RegExp(`^/v1/workspaces/(${workspaceId})/previews/([a-z][a-z0-9-]{0,19})$`);
const templateRead = /^\/v1\/templates(?:\/[a-zA-Z0-9_.-]{1,128})?$/;
const workspaceCreate = z.strictObject({
  external_id: z.string().trim().min(1).max(256),
  template: z.strictObject({
    name: z.string().min(1).max(128),
    version: z.string().min(1).max(128),
  }),
  metadata: z.record(z.string(), z.string()).optional(),
});
const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

type Operation = { kind: "read" | "create" | "stop" } | { kind: "preview"; workspaceId: string; name: string };

function operation(method: string, path: string): Operation | undefined {
  if (
    method === "GET" &&
    (path === "/v1/workspaces" ||
      path === "/v1/workspaces/activity" ||
      workspaceRead.test(path) ||
      templateRead.test(path))
  )
    return { kind: "read" };
  if (method === "POST") {
    if (path === "/v1/workspaces") return { kind: "create" };
    if (workspaceStop.test(path)) return { kind: "stop" };
    const preview = workspacePreview.exec(path);
    if (preview) return { kind: "preview", workspaceId: preview[1]!, name: preview[2]! };
  }
}

async function createBody(request: Request) {
  // Bun rejects excessive bytes before passing the Request to the handler.
  const key = request.headers.get("idempotency-key");
  if (!key || !/^[a-zA-Z0-9_-]{1,200}$/.test(key)) return;
  const value = workspaceCreate.safeParse(await request.json().catch(() => undefined));
  if (!value.success) return;
  const { external_id, template } = value.data;
  return { key, body: { external_id, template, metadata: { purpose: "pocketcoder-lab" } } };
}

async function prepareRequest(
  incoming: Request,
  operation: Operation,
  templates: string[],
): Promise<RequestInit | Response> {
  const { method, signal } = incoming;
  if (operation.kind === "create") {
    const input = await createBody(incoming);
    if (!input) return reply(400, { error: "Invalid workspace creation request" });
    if (!templates.includes(input.body.template.name)) return reply(403, { error: "Workspace template unavailable" });
    return {
      method,
      signal,
      body: JSON.stringify(input.body),
      headers: { "content-type": "application/json", "idempotency-key": input.key },
    };
  }
  return { method, signal };
}

async function forwardResponse(upstream: Response) {
  if (upstream.status >= 500) {
    await upstream.body?.cancel();
    return reply(502, { error: "Workspace controller unavailable" });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}

export function createWorkspaceGateway(options: WorkspaceGatewayOptions, request = fetch) {
  const controller = createWorkspaceController(options.controller, request);
  const checkUrl = `${options.managerOrigin}/v1/workspace-access/check`;
  const authorize = async (grant: string, signal: AbortSignal) => {
    const response = await request(checkUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${grant}` },
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(5000), signal]),
    });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error("Workspace authorization unavailable");
    return account.parse(await response.json());
  };

  const forward = async (target: Operation, incoming: Request, identity: z.infer<typeof account>, url: URL) => {
    if (target.kind === "preview") return preview(target, identity, incoming.signal);
    if (target.kind === "create" && !options.allowLaunch)
      return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });
    const request = await prepareRequest(incoming, target, options.controller.templates);
    if (request instanceof Response) return request;
    return forwardResponse(await controller.request(identity.accountId, `${url.pathname}${url.search}`, request));
  };

  const preview = async (
    target: Extract<Operation, { kind: "preview" }>,
    identity: z.infer<typeof account>,
    signal: AbortSignal,
  ) => {
    const origins = options.preview;
    if (!origins) return reply(503, { error: "Cloud preview service unavailable" });
    const upstream = await controller.withCredential(identity.accountId, (request, credentialExpires) =>
      openWorkspacePreview({ ...target, origins, identity, request, credentialExpires, signal }),
    );
    return await forwardResponse(upstream);
  };

  return async (incoming: Request) => {
    const url = new URL(incoming.url);
    if (incoming.method === "GET" && url.pathname === "/health") return reply(200, { ok: true });
    const target = operation(incoming.method, url.pathname);
    if (!target) return reply(404, { error: "Not found" });
    if (url.search.length > 4096) return reply(400, { error: "Workspace query too large" });
    const grant = readBearer(incoming);
    if (!grant || grant.length > 4096) return reply(401, { error: "Cloud sign-in required" });

    try {
      const identity = await authorize(grant, incoming.signal);
      if (!identity) return reply(401, { error: "Cloud sign-in required" });

      return await forward(target, incoming, identity, url);
    } catch {
      return reply(503, { error: "Cloud Workspaces unavailable" });
    }
  };
}
