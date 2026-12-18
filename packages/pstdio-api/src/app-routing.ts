import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context, Next } from "hono";
import { errorDetails, redactSensitiveText } from "pstdio-logging";
import { registerClientErrors } from "./client-errors";
import { createAccountRoutes } from "./features/account/routes";
import { createResourceActivityRoutes } from "./features/activity/resource-activity-routes";
import { createAgentRoutes } from "./features/agents/routes";
import { createAssetRoutes } from "./features/assets/routes";
import { bearerTokenFrom, MAX_INPUT_BYTES } from "./features/automation/automation-policy";
import { createAutomationRoutes } from "./features/automation/routes";
import type { RouteDeps } from "./features/deps";
import { OAUTH_CALLBACK_PATH } from "./features/extensions/connection-oauth/consent";
import { createExtensionWebviewAssetRoutes } from "./features/extensions/extension-webview-asset-routes";
import { createExtensionRoutes } from "./features/extensions/routes";
import { createFilesystemRoutes } from "./features/filesystem/routes";
import { createHealthRoutes } from "./features/health/routes";
import { createLinkIconRoutes } from "./features/link-icons/routes";
import { createNativeDocumentRoutes } from "./features/native-documents/routes";
import { createNotificationsRoutes } from "./features/notifications/routes";
import { createPerformanceRoutes } from "./features/performance/routes";
import { createProjectRoutes } from "./features/projects/routes";
import { createResourceAnchorRoutes } from "./features/resource-anchors/routes";
import { createEnvironmentRoutes } from "./features/runtime/environment-routes";
import { createBrowserSessionRoutes, createRuntimeRoutes } from "./features/runtime/routes";
import {
  isRuntimeBearerAuthorized,
  isRuntimeBrowserAuthorized,
  isRuntimeOriginAllowed,
  isRuntimeRequestAuthorized,
  type RuntimeSecurity,
  runtimeOrigin,
} from "./features/runtime/runtime-auth";
import { createSessionImportRoutes } from "./features/sessions/imports/routes";
import { createSessionRoutes } from "./features/sessions/routes";
import { createSettingsRoutes } from "./features/settings/routes";
import { createSkillRoutes } from "./features/skills/routes";
import { createSyncRoutes } from "./features/sync/routes";
import { createTerminalRoutes } from "./features/terminal/routes";
import { createTextEditingRoutes } from "./features/text-editing/routes";
import { createBoardViewsRoutes } from "./features/views/routes";
import { createWorkspaceRoutes } from "./features/workspaces/routes";
import { createMediaGrants } from "./features/workspaces/workspace-media-grants";
import { apiLogger } from "./lib/logger";
import { isLoopbackHost } from "./listen-host";
import { ProjectRemovalInProgress } from "./services/project-work";
import { swagger } from "./swagger";
import type { AppBindings } from "./types";

const isPublicPath = (path: string) => path === "/healthz" || path === "/ping";
const isMachineAutomationPath = (path: string) => /^\/v1\/projects\/[^/]+\/automation-runs(?:\/|$)/.test(path);
const isCreateAutomationPath = (method: string, path: string) =>
  method === "POST" && /^\/v1\/projects\/[^/]+\/automation-runs$/.test(path);

const automationBodyTooLarge = (c: Context<AppBindings>) =>
  c.json({ error: "Automation input is too large.", code: "invalid_automation_input" }, 413);

const enforceAutomationBodyLimit = async (c: Context<AppBindings>, next: Next) => {
  const contentLength = Number(c.req.header("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_INPUT_BYTES) return automationBodyTooLarge(c);
  if (!c.req.raw.body) return next();

  const chunks: Uint8Array[] = [];
  const reader = c.req.raw.body.getReader();
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_INPUT_BYTES) {
      await reader.cancel();
      return automationBodyTooLarge(c);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  c.req.raw = new Request(c.req.raw, { body });
  return next();
};

const registerSecureTransport = (app: OpenAPIHono<AppBindings>, security: RuntimeSecurity) => {
  app.use("*", async (c, next) => {
    if (isPublicPath(c.req.path)) {
      await next();
      return;
    }

    if (!isRuntimeOriginAllowed(c.req.raw, security)) {
      return c.json({ error: "Forbidden" }, 403);
    }

    const origin = c.req.header("origin");
    const expectedOrigin = runtimeOrigin(security);
    if (c.req.method === "OPTIONS") {
      if (!origin || origin !== expectedOrigin) return c.json({ error: "Forbidden" }, 403);
      c.header("access-control-allow-origin", origin);
      c.header("access-control-allow-credentials", "true");
      c.header("access-control-allow-headers", "content-type, prefer");
      c.header("access-control-allow-methods", "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS");
      c.header("vary", "Origin");
      return c.body(null, 204);
    }

    await next();
    if (origin && origin === expectedOrigin) {
      c.header("access-control-allow-origin", origin);
      c.header("access-control-allow-credentials", "true");
      c.header("vary", "Origin");
    }
  });
};

const isLoopbackOrigin = (origin: string) => {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
};

// Without a token the API only listens on loopback (see listen-host.ts), but a browser page can
// still reach it. A page from another site sends its own Origin, and a DNS rebinding page reaches
// 127.0.0.1 under its own host name. Both are refused. Loopback dashboards, such as the Vite dev
// server, stay allowed. No CORS headers are sent, so other origins cannot read responses.
const registerLoopbackTransport = (app: OpenAPIHono<AppBindings>) => {
  app.use("*", async (c, next) => {
    if (isPublicPath(c.req.path)) return next();
    const origin = c.req.header("origin");
    if (!isLoopbackHost(new URL(c.req.url).hostname) || (origin && !isLoopbackOrigin(origin))) {
      return c.json({ error: "Forbidden" }, 403);
    }
    return next();
  });
};

const registerApiMiddleware = (
  app: OpenAPIHono<AppBindings>,
  deps: RouteDeps,
  security: RuntimeSecurity | undefined,
) => {
  app.use("*", async (c, next) => {
    if (c.req.path === "/v1/client-errors") return next();
    const start = performance.now();
    try {
      await next();
    } finally {
      apiLogger.info(
        {
          duration_ms: Math.round(performance.now() - start),
          event: "api.request.completed",
          method: c.req.method,
          path: c.req.path,
          request_id: c.req.header("x-request-id"),
          status: c.res.status,
        },
        "API request completed",
      );
    }
  });

  app.use("*", (c, next) =>
    isCreateAutomationPath(c.req.method, c.req.path) ? enforceAutomationBodyLimit(c, next) : next(),
  );

  if (!security) {
    registerLoopbackTransport(app);
    return;
  }

  registerSecureTransport(app, security);
  const media = createMediaGrants();
  media.registerPlayback(app, deps);

  app.use("*", async (c, next) => {
    if (isPublicPath(c.req.path)) {
      await next();
      return;
    }
    // Providers navigate to the callback without the runtime bearer header. The callback
    // consumes an expiring state challenge tied to this host principal and callback URL.
    if (c.req.method === "GET" && c.req.path === OAUTH_CALLBACK_PATH) return next();
    if (!isMachineAutomationPath(c.req.path) && !isRuntimeRequestAuthorized(c.req.raw, security)) {
      await deps.automationService.auditDeniedRoute(bearerTokenFrom(c.req.raw), c.req.path).catch(() => undefined);
      return c.json({ error: "Unauthorized" }, 401);
    }
    c.set("invocationHuman", isRuntimeBrowserAuthorized(c.req.raw, security));
    await next();
  });
  media.registerIssuer(app);
};

const registerApiRoutes = (app: OpenAPIHono<AppBindings>, deps: RouteDeps, terminalOrigins: string[]) => {
  app.route("/", createHealthRoutes(deps));
  app.route("/", createPerformanceRoutes(deps));
  if (deps.runtime) app.route("/runtime", createRuntimeRoutes(deps.runtime));
  app.route("/v1", createProjectRoutes(deps));
  app.route("/v1", createAssetRoutes(deps));
  app.route("/v1", createEnvironmentRoutes(deps));
  app.route("/v1", createAccountRoutes(deps.accountService));
  app.route("/v1", createResourceAnchorRoutes(deps));
  app.route("/v1", createResourceActivityRoutes(deps));
  app.route("/v1", createAutomationRoutes(deps));
  app.route("/v1", createFilesystemRoutes(deps));
  app.route("/v1", createExtensionRoutes(deps));
  app.route("/v1", createNativeDocumentRoutes(deps.nativeDocuments));
  app.route("/v1", createTextEditingRoutes(deps.textEditing));
  app.route("/v1", createAgentRoutes(deps, { allowedOrigins: terminalOrigins }));
  app.route("/v1", createSkillRoutes(deps));
  app.route("/v1", createNotificationsRoutes(deps));
  app.route("/v1", createBoardViewsRoutes(deps));
  app.route("/v1", createSessionRoutes(deps));
  app.route("/v1", createSessionImportRoutes(deps.sessionImports));
  app.route("/v1", createSettingsRoutes(deps));
  app.route("/v1", createLinkIconRoutes());
  app.route("/v1", createWorkspaceRoutes(deps));
  app.route("/v1", createSyncRoutes(deps));
  app.route("/v1", createTerminalRoutes(deps, { allowedOrigins: terminalOrigins }));
};

const registerApiErrorHandler = (app: OpenAPIHono<AppBindings>, security: RuntimeSecurity | undefined) => {
  app.onError((err, c) => {
    if (err instanceof ProjectRemovalInProgress)
      return c.json({ code: "project_removal_in_progress", error: err.message }, 409);
    const secrets = security ? [security.token] : [];
    const message = redactSensitiveText(err.message || "Internal server error", secrets);
    const entry = {
      method: c.req.method,
      path: c.req.path,
      status: 500,
      err: errorDetails(err, secrets),
    };

    apiLogger.error({ event: "api.request.error", ...entry }, "API request failed");

    return c.json({ code: "internal_server_error", error: message }, 500);
  });
};

export const registerApi = (
  app: OpenAPIHono<AppBindings>,
  deps: RouteDeps,
  input: { security: RuntimeSecurity | undefined; terminalOrigins: string[] },
) => {
  app.route("/v1", createExtensionWebviewAssetRoutes(deps));
  if (deps.runtime) app.route("/runtime", createBrowserSessionRoutes(deps.runtime));
  registerApiMiddleware(app, deps, input.security);
  registerClientErrors(app, input.security?.token);
  const security = input.security;
  if (security)
    app.get("/runtime/diagnostics/extensions", async (c) => {
      if (!isRuntimeBearerAuthorized(c.req.raw, security)) return c.json({ error: "Unauthorized" }, 401);
      const sources = await deps.installedExtensionSourcesService.list();
      return c.json(
        sources.map(({ extension_id, version, source_kind }) => ({ id: extension_id, version, source: source_kind })),
      );
    });
  registerApiRoutes(app, deps, input.terminalOrigins);
  registerApiErrorHandler(app, input.security);
  swagger(app);
};
