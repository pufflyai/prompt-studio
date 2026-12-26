import { describe, expect, setDefaultTimeout } from "bun:test";
import { type EndpointApp, testEndpoint } from "./test-utils/test-with-app";

setDefaultTimeout(10_000);

const testAuth = (name: string, run: (handle: EndpointApp) => Promise<void>) =>
  testEndpoint(name, run, () => ({ host: { kind: "standalone", token: "test-token" } }));

describe("api authentication", () => {
  testAuth("returns 401 when token is missing", async (handle) => {
    const res = await handle.app.request("/v1/projects/query");

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  testAuth("returns 401 when token is invalid", async (handle) => {
    const res = await handle.app.request("/v1/projects/query", {
      headers: {
        Authorization: "Bearer wrong-token",
      },
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  testAuth("allows requests with a valid bearer token", async (handle) => {
    const res = await handle.app.request("/v1/projects/query", {
      headers: {
        Authorization: "Bearer test-token",
      },
    });

    expect(res.status).toBe(200);
  });

  testAuth("allows requests with lowercase bearer scheme", async (handle) => {
    const res = await handle.app.request("/v1/projects/query", {
      headers: {
        Authorization: "bearer test-token",
      },
    });

    expect(res.status).toBe(200);
  });

  testAuth("allows requests with extra whitespace around token", async (handle) => {
    const res = await handle.app.request("/v1/projects/query", {
      headers: {
        Authorization: "Bearer   test-token   ",
      },
    });

    expect(res.status).toBe(200);
  });

  testAuth("link icons need the runtime token", async (handle) => {
    const path = `/v1/link-icons?url=${encodeURIComponent("http://127.0.0.1:9/")}`;

    expect((await handle.app.request(path)).status).toBe(401);
    const res = await handle.app.request(path, { headers: { Authorization: "Bearer test-token" } });
    expect(res.status).toBe(404);
  });

  testAuth("keeps health endpoints public", async (handle) => {
    const res = await handle.app.request("/healthz");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  testAuth("rejects unauthenticated CORS preflight requests when no browser origin is configured", async (handle) => {
    const res = await handle.app.request("/v1/projects/query", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
      },
    });

    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  testAuth("video range reads and grant creation require authentication", async (handle) => {
    const path = "/v1/workspaces/unknown/media?path=example.mp4";
    expect((await handle.app.request(path)).status).toBe(401);
    expect((await handle.app.request(path, { method: "POST" })).status).toBe(401);
    expect((await handle.app.request("/v1/workspace-media?grant=invalid")).status).toBe(401);
    const headers = { Authorization: "Bearer test-token" };
    const issued = await handle.app.request(path, { method: "POST", headers });
    expect(issued.status).toBe(200);
    const { grant } = await issued.json();
    expect((await handle.app.request(`/v1/workspace-media?grant=${grant}`)).status).toBe(404);
  });
});
