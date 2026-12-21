import { identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import { readBearer } from "../device-http";
import { DeviceAccessDenied } from "../renewal-errors";
import { type ControllerOptions, createWorkspaceController } from "./controller";
import { jobFamily } from "./job-template";
import { jobRequest, lookupJob, submitJob, type WorkspaceJobs } from "./jobs";
import {
  createWorkspaceMonitoring,
  type MonitoringPath,
  monitoringPath,
  type WorkspaceMonitoringOptions,
} from "./monitoring";
import { openWorkspacePreview, type WorkspacePreviewOrigins } from "./preview";
import { registerPreviewKey } from "./preview-revocation";

export interface WorkspaceGatewayOptions {
  previewServiceToken?: string;
  managerOrigin: string;
  controller: ControllerOptions;
  preview?: WorkspacePreviewOrigins;
  monitoring?: WorkspaceMonitoringOptions;
  allowLaunch: boolean;
  jobs?: WorkspaceJobs;
}

const admissionReadiness = z.object({ checks: z.object({ "policy-reconciliation": z.literal("ok") }) });
const account = z.object({
  enrollment: z.string().optional(),
  previewPath: z.string().optional(),
  previewDeadline: z.number().optional(),
  accountId: identitySchema,
  deviceId: identitySchema,
  expiresAt: z.iso.datetime(),
});
function previewAllowed(identity: z.infer<typeof account>, target: Operation, path: string) {
  return !identity.previewPath || (target.kind === "preview" && identity.previewPath === path);
}

function previewAccess(identity: z.infer<typeof account>, manager: string) {
  if (identity.previewPath) return { deadline: identity.previewDeadline };
  return { link: { manager, enrollment: identity.enrollment } };
}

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

const gatewayFailure = (error: unknown) =>
  error instanceof DeviceAccessDenied
    ? reply(401, { error: "Cloud sign-in required" })
    : reply(503, { error: "Cloud Workspaces unavailable" });

type Operation =
  | { kind: "users" }
  | { kind: "job" }
  | { kind: "read" | "create" | "stop" }
  | { kind: "preview"; workspaceId: string; name: string }
  | { kind: "monitoring"; path: MonitoringPath };

function jobPath(method: string, path: string) {
  return (
    (path === "/v1/workspaces/jobs" && ["GET", "POST"].includes(method)) ||
    (path === "/v1/workspaces/transfers" && method === "POST")
  );
}
function operation(method: string, path: string, jobs: boolean): Operation | undefined {
  if (jobs && jobPath(method, path)) return { kind: "job" };
  if (jobs && path === `/v1/templates/${jobFamily}`) return;
  if (method === "GET" && path === "/v1/workspaces/monitoring/users") return { kind: "users" };
  const monitor = monitoringPath(method, path);
  if (monitor) return { kind: "monitoring", path: monitor };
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

async function forwardResponse(upstream: Response, filterJobVersions = false) {
  if (upstream.status >= 500) {
    await upstream.body?.cancel();
    return reply(502, { error: "Workspace controller unavailable" });
  }
  if (filterJobVersions && upstream.ok) {
    const page = await upstream.json();
    return reply(upstream.status, {
      ...page,
      items: page.items.filter((item: { name: string }) => item.name !== jobFamily),
    });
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
  const names = new Set(options.jobs ? [jobFamily] : []);
  const controller = createWorkspaceController(
    { ...options.controller, templates: [...new Set([...options.controller.templates, ...names])] },
    request,
  );
  const monitoring =
    options.monitoring && createWorkspaceMonitoring(options.monitoring, options.controller.issuer, request);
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

  const admissionReady = async (signal: AbortSignal) => {
    if (!options.allowLaunch) return false;
    const response = await request(new URL("/readyz", options.controller.origin), {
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

  const forward = async (
    target: Exclude<Operation, { kind: "monitoring" | "users" }>,
    incoming: Request,
    identity: Identity,
    grant: string,
    url: URL,
  ) => {
    const { signal } = incoming;
    if (target.kind === "create" && !options.allowLaunch)
      return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });
    if (target.kind === "preview" && (!options.preview || !options.previewServiceToken))
      return reply(503, { error: "Cloud preview service unavailable" });
    const stillAuthorized = async () => {
      const current = await authorize(grant, signal);
      return (
        current?.accountId === identity.accountId &&
        current.deviceId === identity.deviceId &&
        Date.parse(current.expiresAt) > Date.now()
      );
    };
    const prepared =
      target.kind === "job"
        ? await jobRequest(
            options.jobs!,
            incoming,
            identity.accountId,
            () => admissionReady(signal),
            !!options.preview && !!options.previewServiceToken,
            async (manifest) => (await stillAuthorized()) && controller.publishRuntime(manifest),
          )
        : await prepareRequest(
            incoming,
            target,
            options.controller.templates.filter((name) => !names.has(name)),
          );
    if (prepared instanceof Response) return prepared;
    if (target.kind === "create" && !(await admissionReady(signal)))
      return reply(503, { error: "Workspace launch unavailable", code: "workspace.launch_unavailable" });

    const signedIn =
      (request: (path: string, init?: RequestInit) => Promise<Response>) => async (path: string, init?: RequestInit) =>
        (await stillAuthorized()) ? request(path, init) : reply(401, { error: "Cloud sign-in required" });
    return controller.withCredential(identity.accountId, async (runtimeRequest) => {
      const checkedRequest = signedIn(runtimeRequest);
      // A retry can follow the last funded job. Recover its receipt without a new launch.
      if ("block" in prepared && prepared.block) {
        const { block, externalId, jobHash } = prepared;
        const prior = await lookupJob(checkedRequest, signal, externalId, jobHash, block);
        return prior === block ? block : forwardResponse(prior);
      }
      if (target.kind === "preview") {
        return forwardResponse(
          await openWorkspacePreview({
            ...target,
            origins: options.preview!,
            ...previewAccess(identity, options.controller.issuer),
            previewReady: options.jobs?.previewReady,
            identity,
            request: checkedRequest,
            previewRequest: async (expires) => {
              const key = await controller.previewCredential(identity.accountId, expires);
              await registerPreviewKey(options, grant, key, request);
              return signedIn(key.request);
            },
            signal,
          }),
        );
      }
      if ((target.kind === "create" || target.kind === "job") && !(await admissionReady(signal)))
        return reply(503, { error: "Workspace launch unavailable" });
      return forwardResponse(
        target.kind === "job"
          ? await submitJob(prepared, checkedRequest)
          : await checkedRequest(`${url.pathname}${url.search}`, prepared),
        !!options.jobs && url.pathname === "/v1/templates",
      );
    });
  };

  async function directoryPage(accountId: string, url: URL, grant: string, signal: AbortSignal) {
    if (!options.monitoring?.accounts.includes(accountId)) return reply(403, { error: "Operator access required" });
    const params = z
      .strictObject({ cursor: z.string().max(512).optional() })
      .safeParse(Object.fromEntries(url.searchParams));
    if (!params.success) return reply(400, { error: "Invalid directory request" });
    const response = await request(`${options.managerOrigin}/v1/workspace-access/users${url.search}`, {
      method: "POST",
      headers: { authorization: `Bearer ${grant}` },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    return forwardResponse(response);
  }

  async function operatorRead(
    target: Extract<Operation, { kind: "monitoring" | "users" }>,
    accountId: string,
    url: URL,
    grant: string,
    signal: AbortSignal,
  ) {
    if (target.kind === "users") return await directoryPage(accountId, url, grant, signal);

    if (!monitoring) return reply(404, { error: "Cloud monitoring unavailable" });
    return await monitoring(accountId, target.path, url.search, signal);
  }

  return async (incoming: Request) => {
    const url = new URL(incoming.url);
    if (incoming.method === "GET" && url.pathname === "/health") return reply(200, { ok: true });
    const target = operation(incoming.method, url.pathname, !!options.jobs);
    if (!target) return reply(404, { error: "Not found" });
    if (url.search.length > 4096) return reply(400, { error: "Workspace query too large" });
    const grant = readBearer(incoming);
    if (!grant || grant.length > 4096) return reply(401, { error: "Cloud sign-in required" });

    try {
      const identity = await authorize(grant, incoming.signal);
      if (!identity || Date.parse(identity.expiresAt) <= Date.now())
        return reply(401, { error: "Cloud sign-in required" });

      if (!previewAllowed(identity, target, url.pathname)) return reply(403, { error: "Preview access denied" });
      if (target.kind === "users" || target.kind === "monitoring")
        return await operatorRead(target, identity.accountId, url, grant, incoming.signal);
      return await forward(target, incoming, identity, grant, url);
    } catch (error) {
      return gatewayFailure(error);
    }
  };
}
