import { OpenAPIHono } from "@hono/zod-openapi";
import { BROWSER_LOGIN_FRAGMENT_PARAM, type RuntimeReadyResponse } from "pst-api-contracts";
import { shutdownLogger } from "../../lib/logger";
import type { AppBindings } from "../../types";
import type { RuntimeAdmission } from "./runtime-admission";
import {
  type BrowserSessions,
  isRuntimeBearerAuthorized,
  isRuntimeOriginAllowed,
  isRuntimeOwnerBootstrapAuthorized,
  isRuntimeRequestAuthorized,
} from "./runtime-auth";

export type RuntimeOwnerType = "desktop" | "persistent";

export type RuntimeActivityItem = {
  id: string;
  label: string;
  description?: string;
};

export type RuntimeActivitySummary = {
  sessions: RuntimeActivityItem[];
  terminals: RuntimeActivityItem[];
  jobs: RuntimeActivityItem[];
};

type RuntimeControlEvent = {
  type: "intentional_shutdown";
  instanceId: string;
};

export interface RuntimeHost {
  instanceId: string;
  token: string;
  /** Native shell bootstrap; never the general API bearer. */
  browserOwnerToken?: string;
  origin: () => string | null;
  ownerType: () => RuntimeOwnerType;
  promote: () => Promise<void>;
  announceShutdown: () => void;
  subscribe: (listener: (event: RuntimeControlEvent) => void) => () => void;
  shutdown: () => Promise<void>;
}

export type RuntimeRouteDeps = {
  host: RuntimeHost;
  browserSessions: BrowserSessions;
  activity: () => Promise<RuntimeActivitySummary>;
  admission: RuntimeAdmission;
  cancelActivity: (activity: RuntimeActivitySummary) => Promise<void>;
  /** Project folders the operating system does not let this process read. */
  blockedFolders: () => Promise<string[]>;
};

const isExpectedInstance = (value: unknown, instanceId: string) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return (value as Record<string, unknown>).instanceId === instanceId;
};

const hasActivity = (activity: RuntimeActivitySummary) =>
  activity.sessions.length > 0 || activity.terminals.length > 0 || activity.jobs.length > 0;

const readJson = async (request: Request) => {
  try {
    return (await request.json()) as unknown;
  } catch {
    return null;
  }
};

// The dashboard redeems a login code before it has a session, so this route runs before the
// API's auth middleware. The single-use code is the credential.
export const createBrowserSessionRoutes = (deps: RuntimeRouteDeps) => {
  const routes = new OpenAPIHono<AppBindings>();

  routes.post("/browser-session", async (c) => {
    if (!isRuntimeOriginAllowed(c.req.raw, { origin: deps.host.origin, token: deps.host.token })) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const body = await readJson(c.req.raw);
    const code = typeof body === "object" && body !== null ? (body as Record<string, unknown>).code : undefined;
    const secret = typeof code === "string" ? deps.browserSessions.redeemLoginCode(code) : null;
    c.header("cache-control", "no-store");
    if (!secret) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ secret });
  });

  return routes;
};

export const createRuntimeRoutes = (deps: RuntimeRouteDeps) => {
  const routes = new OpenAPIHono<AppBindings>();
  const security = { origin: deps.host.origin, token: deps.host.token, browserSessions: deps.browserSessions };

  routes.use("*", async (c, next) => {
    if (!isRuntimeOriginAllowed(c.req.raw, security)) return c.json({ error: "Forbidden" }, 403);
    // Only runtime token holders, the desktop shell and the CLI, may sign a browser in.
    const authorized = c.req.path.endsWith("/browser-login")
      ? isRuntimeBearerAuthorized(c.req.raw, security)
      : isRuntimeRequestAuthorized(c.req.raw, security);
    if (!authorized) return c.json({ error: "Unauthorized" }, 401);
    await next();
  });

  // The code travels in the fragment, so it never reaches a server, a request log, or a Referer.
  routes.post("/browser-login", (c) => {
    const owner = isRuntimeOwnerBootstrapAuthorized(c.req.raw, deps.host.browserOwnerToken);
    if (c.req.header("x-pstdio-owner-bootstrap") && !owner) return c.json({ error: "Unauthorized" }, 401);
    const code = deps.browserSessions.createLoginCode({ owner });
    return c.json({ url: `${deps.host.origin()}/#${BROWSER_LOGIN_FRAGMENT_PARAM}=${code}` });
  });

  routes.get("/ready", (c) =>
    c.json({
      instanceId: deps.host.instanceId,
      ok: true as const,
      ownerType: deps.host.ownerType(),
      protocolVersion: 1 as const,
    } satisfies RuntimeReadyResponse),
  );

  routes.get("/activity", async (c) => c.json(await deps.activity()));

  routes.get("/folder-access", async (c) => c.json({ blocked: await deps.blockedFolders() }));

  routes.post("/promote", async (c) => {
    const body = await readJson(c.req.raw);
    if (!isExpectedInstance(body, deps.host.instanceId)) {
      return c.json({ error: "runtime_instance_mismatch" }, 409);
    }

    await deps.host.promote();
    return c.json({ instanceId: deps.host.instanceId, ownerType: deps.host.ownerType() });
  });

  routes.post("/shutdown", async (c) => {
    const body = await readJson(c.req.raw);
    if (!isExpectedInstance(body, deps.host.instanceId)) {
      return c.json({ error: "runtime_instance_mismatch" }, 409);
    }

    const force = (body as Record<string, unknown>).force === true;
    const result = await deps.admission.shutdown(deps.activity, force, (body as Record<string, unknown>).confirmation);
    if (result.state === "closing") return c.json({ error: "runtime_closing" }, 409);
    if (result.state === "active") {
      return c.json({ activity: result.activity, confirmation: result.confirmation, error: "runtime_active" }, 409);
    }

    // Admission has closed. A failed cleanup must not strand a runtime that can no longer accept work.
    try {
      if (force || hasActivity(result.activity)) await deps.cancelActivity(result.activity);
    } catch (err) {
      shutdownLogger.warn(
        { err, event: "runtime.shutdown.activity_cleanup_failed" },
        "Activity cleanup failed during shutdown",
      );
    }
    try {
      deps.host.announceShutdown();
    } catch (err) {
      shutdownLogger.warn({ err, event: "runtime.shutdown.announcement_failed" }, "Could not announce shutdown");
    }
    setTimeout(() => void deps.host.shutdown(), 0);
    return c.json({ ok: true as const }, 202);
  });

  routes.get("/events", (c) => {
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let unsubscribe = () => {};
        const keepalive = () => controller.enqueue(encoder.encode(": keepalive\n\n"));
        const timer = setInterval(keepalive, 1000);
        cleanup = () => {
          clearInterval(timer);
          unsubscribe();
          c.req.raw.signal.removeEventListener("abort", cleanup);
        };
        keepalive();
        unsubscribe = deps.host.subscribe((event) => {
          controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
          controller.close();
          cleanup();
        });
        c.req.raw.signal.addEventListener("abort", cleanup, { once: true });
        if (c.req.raw.signal.aborted) cleanup();
      },
      cancel: () => cleanup(),
    });

    return new Response(stream, {
      headers: {
        "cache-control": "no-cache",
        "content-type": "text/event-stream",
      },
    });
  });

  return routes;
};

export * from "../../lib/pglite-recovery-hint";
export * from "../extensions/extension-request-timeout";

/** Publication preparation is a local runtime operation; load it only on the explicit CLI path. */
export const prepareRegistryPublication = async (
  ...args: Parameters<typeof import("../extensions/prepare-registry-publication").prepareRegistryPublication>
) => {
  const publication = await import("../extensions/prepare-registry-publication");
  return publication.prepareRegistryPublication(...args);
};
