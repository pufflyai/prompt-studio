import { describe, expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createClient } from "@pstdio/sdk/client";
import type { AppBindings } from "../../types";
import {
  createBrowserSessionRoutes,
  createRuntimeRoutes,
  type RuntimeActivitySummary,
  type RuntimeHost,
} from "./routes";
import { RuntimeAdmission } from "./runtime-admission";
import { createBrowserSessions } from "./runtime-auth";

const emptyActivity = (): RuntimeActivitySummary => ({ jobs: [], sessions: [], terminals: [] });

const createHarness = (
  input: {
    failure?: "cleanup" | "announcement" | "none";
    activity?: RuntimeActivitySummary | (() => RuntimeActivitySummary | Promise<RuntimeActivitySummary>);
  } = {},
) => {
  let ownerType: "desktop" | "persistent" = "desktop";
  const calls: string[] = [];
  const listeners = new Set<(event: { type: "intentional_shutdown"; instanceId: string }) => void>();
  const host: RuntimeHost = {
    instanceId: "runtime-one",
    token: "runtime-secret",
    origin: () => "http://127.0.0.1:43123",
    ownerType: () => ownerType,
    promote: async () => {
      ownerType = "persistent";
    },
    announceShutdown: () => {
      const event = { type: "intentional_shutdown" as const, instanceId: "runtime-one" };
      calls.push("announce");
      if (input.failure === "announcement") throw new Error("Cannot write shutdown receipt");
      for (const listener of listeners) listener(event);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    shutdown: async () => {
      calls.push("shutdown");
    },
  };
  const deps = {
    host,
    admission: new RuntimeAdmission(),
    browserSessions: createBrowserSessions(),
    activity: async () =>
      typeof input.activity === "function" ? input.activity() : (input.activity ?? emptyActivity()),
    cancelActivity: async () => {
      calls.push("cancel");
      if (input.failure === "cleanup") throw new Error("Terminal cleanup failed");
    },
    blockedFolders: async () => ["/projects/protected"],
  };
  const app = new OpenAPIHono<AppBindings>();
  app.route("/runtime", createBrowserSessionRoutes(deps));
  app.route("/runtime", createRuntimeRoutes(deps));
  const request = (path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { authorization: "Bearer runtime-secret", ...init.headers } });
  return { app, calls, host, request, listeners };
};

const waitFor = async (condition: () => boolean | Promise<boolean>) => {
  while (!(await condition())) await Bun.sleep(1);
};

describe("runtime control routes", () => {
  test("reports project folders this process may not read to runtime token holders only", async () => {
    const { app, request } = createHarness();
    expect((await app.request("/runtime/folder-access")).status).toBe(401);
    expect(await (await request("/runtime/folder-access")).json()).toEqual({ blocked: ["/projects/protected"] });
  });

  test("releases the event subscription when the reader cancels", async () => {
    const { request, listeners } = createHarness();
    const response = await request("/runtime/events");
    expect(listeners.size).toBe(1);
    await response.body!.cancel();
    expect(listeners.size).toBe(0);
  });
  test("keeps a quiet socket alive and delivers a later shutdown", async () => {
    const { app, host } = createHarness();
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 2, fetch: app.fetch });
    const abort = new AbortController();
    const announce = setTimeout(() => host.announceShutdown(), 3000);
    try {
      const connecting = fetch(`http://127.0.0.1:${server.port}/runtime/events`, {
        headers: { authorization: "Bearer runtime-secret" },
        signal: abort.signal,
      });
      const response = await Promise.race([connecting, Bun.sleep(200).then(() => null)]);
      expect(response).not.toBeNull();
      if (!response) return;
      expect(await response.text()).toContain('"type":"intentional_shutdown"');
    } finally {
      clearTimeout(announce);
      abort.abort();
      server.stop(true);
    }
  });

  test("requires the descriptor bearer token", async () => {
    const { app } = createHarness();

    expect((await app.request("/runtime/ready")).status).toBe(401);
    expect((await app.request("/runtime/ready", { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
  });

  test("returns authenticated runtime identity and readiness", async () => {
    const { app, request } = createHarness();
    const client = createClient({
      baseUrl: "http://127.0.0.1:43123",
      token: "runtime-secret",
      fetch: Object.assign(async (url: unknown, init?: RequestInit) => app.request(String(url), init), {
        preconnect: fetch.preconnect,
      }),
    });
    const identity: import("pst-api-contracts").RuntimeReadyResponse = await client.runtime.ready();
    expect(identity).toEqual({ instanceId: "runtime-one", ok: true, ownerType: "desktop", protocolVersion: 1 });
    const response = await request("/runtime/ready");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      instanceId: "runtime-one",
      ok: true,
      ownerType: "desktop",
      protocolVersion: 1,
    });
  });

  test("signs a browser in through a login link that only the runtime token can create", async () => {
    const { app, request } = createHarness();
    const created = await request("/runtime/browser-login", { method: "POST" });
    const { url } = (await created.json()) as { url: string };
    expect(url).toStartWith("http://127.0.0.1:43123/#browser-login=");
    const code = new URLSearchParams(new URL(url).hash.slice(1)).get("browser-login");

    const redeemed = await app.request("http://127.0.0.1:43123/runtime/browser-session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123" },
      body: JSON.stringify({ code }),
    });
    expect(redeemed.status).toBe(200);
    expect(redeemed.headers.get("cache-control")).toBe("no-store");
    expect(redeemed.headers.get("set-cookie")).toBeNull();
    const { secret } = (await redeemed.json()) as { secret: string };

    const ready = await app.request("http://127.0.0.1:43123/runtime/ready", {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(ready.status).toBe(200);
    const login = await app.request("http://127.0.0.1:43123/runtime/browser-login", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(login.status).toBe(401);
  });

  test("promotes desktop ownership atomically and never demotes", async () => {
    const { host, request } = createHarness();
    const promote = () =>
      request("/runtime/promote", {
        body: JSON.stringify({ instanceId: "runtime-one" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

    expect((await promote()).status).toBe(200);
    expect(host.ownerType()).toBe("persistent");
    expect((await promote()).status).toBe(200);
    expect(host.ownerType()).toBe("persistent");
  });

  test("rejects lifecycle mutations targeting a replacement instance", async () => {
    const { request } = createHarness();
    const response = await request("/runtime/promote", {
      body: JSON.stringify({ instanceId: "replacement" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(response.status).toBe(409);
  });

  test("reports backend-authoritative activity and refuses an unconfirmed shutdown", async () => {
    const activity: RuntimeActivitySummary = {
      sessions: [{ id: "session-one", label: "Implement runtime" }],
      terminals: [{ id: "terminal-one", label: "zsh" }],
      jobs: [{ id: "job-one", label: "project/heartbeat" }],
    };
    const { calls, request } = createHarness({ activity });

    const activityResponse = await request("/runtime/activity");
    expect(await activityResponse.json()).toEqual(activity);

    const shutdownResponse = await request("/runtime/shutdown", {
      body: JSON.stringify({ force: false, instanceId: "runtime-one" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(shutdownResponse.status).toBe(409);
    expect(await shutdownResponse.json()).toEqual({
      activity,
      confirmation: expect.any(String),
      error: "runtime_active",
    });
    expect(calls).toEqual([]);
  });

  test("rechecks consent when new work arrives between confirmation and shutdown", async () => {
    const activity = emptyActivity();
    activity.sessions.push({ id: "same", label: "Session" });
    const { request, calls } = createHarness({ activity });
    const stop = (confirmation?: string) =>
      request("/runtime/shutdown", {
        method: "POST",
        body: JSON.stringify({ instanceId: "runtime-one", force: false, confirmation }),
      });
    const first = (await (await stop()).json()) as { confirmation: string };
    expect(first.confirmation).toBeString();
    activity.jobs.push({ id: "same", label: "New job" });
    const stale = await stop(first.confirmation);
    expect(stale.status).toBe(409);
    const fresh = (await stale.json()) as { confirmation: string; activity: RuntimeActivitySummary };
    expect(fresh.activity).toEqual(activity);
    expect(calls).toEqual([]);
    expect((await stop(fresh.confirmation)).status).toBe(202);
    expect(calls).toEqual(["cancel", "announce"]);
  });

  test.each([
    "none",
    "cleanup",
    "announcement",
  ] as const)("forced shutdown finishes after admission closes (failure: %s)", async (failure) => {
    const activity: RuntimeActivitySummary = {
      sessions: [{ id: "session-one", label: "Implement runtime" }],
      terminals: [],
      jobs: [],
    };
    const { calls, request } = createHarness({ activity, failure });

    const response = await request("/runtime/shutdown", {
      body: JSON.stringify({ force: true, instanceId: "runtime-one" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(response.status).toBe(202);
    await waitFor(() => calls.includes("shutdown"));
    expect(calls).toEqual(["cancel", "announce", "shutdown"]);
  });

  test("streams the intentional shutdown event before disconnect", async () => {
    const { host, request } = createHarness();
    const response = await request("/runtime/events");
    const body = response.body!.getReader();
    await body.read();

    host.announceShutdown();
    const event = new TextDecoder().decode((await body.read()).value);

    expect(event).toContain('"type":"intentional_shutdown"');
    expect(event).toContain('"instanceId":"runtime-one"');
  });
});

test("shutdown retries a scan crossed by session admission and closes admission before cancellation", async () => {
  const admission = new RuntimeAdmission();
  const activity = emptyActivity();
  const read = async () => structuredClone(activity);
  const started = Promise.withResolvers<void>();
  const firstScan = admission.shutdown(read, false, undefined);
  const create = admission.track(async () => {
    await started.promise;
    activity.sessions.push({ id: "s", label: "Session" });
  });
  const pending = create();
  started.resolve();
  await pending;
  const first = await firstScan;
  if (first.state !== "active") throw new Error("Shutdown missed the new session");
  // A new run can reuse the same session ID.
  expect(admission.admit()).toBe(true);
  const retry = await admission.shutdown(read, false, first.confirmation);
  if (retry.state !== "active") throw new Error("Consent was reused for a different run");
  expect((await admission.shutdown(read, false, retry.confirmation)).state).toBe("accepted");
  expect(admission.admit()).toBe(false);
  await expect(create()).rejects.toThrow("Runtime is shutting down");
});
