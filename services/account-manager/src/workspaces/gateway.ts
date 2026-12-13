import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { readBearer } from "../device-http";
import { type ControllerOptions, createWorkspaceController } from "./controller";
import { openWorkspacePreview, type WorkspacePreviewOrigins } from "./preview";
import { forwardRunner, runnerPrefix, type runnerSchema } from "./runner";

export interface WorkspaceGatewayOptions {
  runner?: z.infer<typeof runnerSchema>;
  managerOrigin: string;
  controller: ControllerOptions;
  preview?: WorkspacePreviewOrigins;
  allowLaunch: boolean;
}

const admissionReadiness = z.object({ checks: z.object({ "policy-reconciliation": z.literal("ok") }) });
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

  const admissionReady = async (signal: AbortSignal, origin = options.controller.origin) => {
    if (!options.allowLaunch) return false;
    const response = await request(new URL("/readyz", origin), {
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(3000), signal]),
    }).catch(() => undefined);
    if (!response?.ok) {
      await response?.body?.cancel();
      return false;
    }
    return admissionReadiness.safeParse(await response.json().catch(() => undefined)).success;
  };

  type Identity = z.infer<typeof account>;

  const forward = async (target: Operation, incoming: Request, identity: Identity, grant: string, url: URL) => {
    const { signal } = incoming;
    if (target.kind === "create" && !options.allowLaunch)
      return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });
    if (target.kind === "preview" && !options.preview)
      return reply(503, { error: "Cloud preview service unavailable" });
    const prepared = await prepareRequest(incoming, target, options.controller.templates);
    if (prepared instanceof Response) return prepared;
    if (target.kind === "create" && !(await admissionReady(signal)))
      return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });

    return controller.withCredential(identity.accountId, async (request, credentialExpires) => {
      const checkedRequest = async (path: string, init?: RequestInit) => {
        const current = await authorize(grant, signal);
        if (
          !current ||
          current.accountId !== identity.accountId ||
          current.deviceId !== identity.deviceId ||
          Date.parse(current.expiresAt) <= Date.now()
        )
          return reply(401, { error: "Cloud sign-in required" });
        return request(path, init);
      };
      if (target.kind === "preview") {
        return forwardResponse(
          await openWorkspacePreview({
            ...target,
            origins: options.preview!,
            identity,
            request: checkedRequest,
            credentialExpires,
            signal,
          }),
        );
      }
      if (target.kind === "create" && !(await admissionReady(signal)))
        return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });
      return forwardResponse(await checkedRequest(`${url.pathname}${url.search}`, prepared));
    });
  };

  return async (incoming: Request) => {
    const url = new URL(incoming.url);
    if (incoming.method === "GET" && url.pathname === "/health") return reply(200, { ok: true });
    const target =
      options.runner && url.pathname.startsWith(`${runnerPrefix}/`)
        ? { kind: "runner" as const, runner: options.runner }
        : operation(incoming.method, url.pathname);
    if (!target) return reply(404, { error: "Not found" });
    if (url.search.length > 4096) return reply(400, { error: "Workspace query too large" });
    const grant = readBearer(incoming);
    if (!grant || grant.length > 4096) return reply(401, { error: "Cloud sign-in required" });

    try {
      const identity = await authorize(grant, incoming.signal);
      if (!identity || Date.parse(identity.expiresAt) <= Date.now())
        return reply(401, { error: "Cloud sign-in required" });
      if (target.kind === "runner")
        return await forwardRunner(
          target.runner,
          incoming,
          url,
          identity.accountId,
          Date.parse(identity.expiresAt),
          () => admissionReady(incoming.signal, target.runner.origin),
          request,
          async () => {
            const current = await authorize(grant, incoming.signal);
            return Boolean(
              current &&
                current.accountId === identity.accountId &&
                current.deviceId === identity.deviceId &&
                Date.parse(current.expiresAt) > Date.now(),
            );
          },
        );
      return await forward(target, incoming, identity, grant, url);
    } catch {
      return reply(503, { error: "Cloud Workspaces unavailable" });
    }
  };
}
