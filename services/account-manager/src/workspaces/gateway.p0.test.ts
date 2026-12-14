import { expect, test } from "bun:test";
import { createWorkspaceGateway } from "./gateway";

const managerOrigin = "https://accounts.fixture.test/accounts";
const controllerOrigin = "http://controller.fixture.test";
const workspaceId = "2aaea07d-92a5-4b52-870f-f882416517e4";
const principalId = "9ac44220-a5fc-451d-8415-184a3f031307";

test("serves Cloud monitoring through an approved device sign-in", async () => {
  const origin = "http://monitoring.fixture.test";
  const readerToken = "cloud-reader\\fixture";
  const deployment = { id: "fixture-cloud", managerOrigin };
  const prefix = "/v1/workspaces/monitoring";
  let upstreamReads = 0;
  let observedDeployment = deployment.id;
  let observedEnvironment = "production";
  let reflectReader = false;
  const stub = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    if (url.href === `${managerOrigin}/v1/workspace-access/check`) {
      const grant = headers.get("authorization");
      if (grant === "Bearer revoked-grant") return Response.json({}, { status: 401 });
      return Response.json({
        accountId: grant === "Bearer operator-grant" ? "operator" : "viewer",
        deviceId: "fixture-device",
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      });
    }
    upstreamReads++;
    expect(url.origin).toBe(origin);
    expect(headers.get("authorization")).toBe(`Bearer ${readerToken}`);
    if (url.pathname === "/health")
      return Response.json({ status: "ok", deployment, environment: "production", schemaVersion: 1 });
    expect(url.searchParams.has("deployment")).toBe(false);
    expect(headers.get("x-pstdio-monitoring-deployment")).toBe(deployment.id);
    expect(headers.get("x-pstdio-monitoring-manager-origin")).toBe(managerOrigin);
    const identity = {
      "x-pstdio-monitoring-deployment": observedDeployment,
      "x-pstdio-monitoring-manager-origin": managerOrigin,
      "x-monitoring-environment": observedEnvironment,
    };
    if (url.pathname === "/loki/api/v1/query_range") {
      expect(url.searchParams.get("query")).toBe('{environment="production",service=~"relay|manager"}');
      return Response.json(
        {
          status: "success",
          data: {
            result: [
              {
                stream: { service: "relay", accountId: "private-account" },
                values: [
                  [
                    "1797220000000000001",
                    '{"body":"sync_document_failed","attributes":{"cause":"DatabaseError:40001","context":"private-workspace"}}',
                  ],
                  ["1797220000000000000", "raw log line with private contents"],
                ],
              },
            ],
          },
        },
        { headers: identity },
      );
    }
    expect(url.pathname).toBe("/prometheus/api/v1/query");
    expect(url.searchParams.get("query")).toContain(
      'kube_node_status_condition{environment="production",condition="Ready",status="true"}',
    );
    if (reflectReader)
      return new Response(JSON.stringify({ status: readerToken }).replace("cloud", "clou\\u0064"), {
        headers: identity,
      });
    return Response.json({ status: "success" }, { headers: identity });
  }) as typeof fetch;
  const gateway = createWorkspaceGateway(
    {
      managerOrigin,
      allowLaunch: false,
      controller: { origin: controllerOrigin, issuer: managerOrigin, operatorToken: "fixture", templates: [] },
      monitoring: { origin, readerToken, accounts: ["operator"] },
    },
    stub,
  );
  const call = (path: string, token?: string, method = "GET") =>
    gateway(
      new Request(`https://workspaces.fixture.test${prefix}${path}`, {
        method,
        headers: token ? { authorization: `Bearer ${token}` } : undefined,
      }),
    );

  expect((await call("/health")).status).toBe(401);
  expect((await call("/health", "revoked-grant")).status).toBe(401);
  expect((await call("/health", "viewer-grant")).status).toBe(403);
  expect((await call("/write/metrics", "operator-grant", "POST")).status).toBe(404);
  expect((await call("/prometheus/api/v1/query?query=metric", "operator-grant")).status).toBe(404);
  expect((await call("/loki/api/v1/query_range?query=private", "operator-grant")).status).toBe(404);
  expect((await call("/metrics?view=nodes", "operator-grant")).status).toBe(400);
  const identity = `deployment=${deployment.id}&environment=production`;
  expect((await call(`/metrics?view=nodes&query=raw&${identity}`, "operator-grant")).status).toBe(400);
  expect((await call(`/metrics?view=toString&${identity}`, "operator-grant")).status).toBe(400);
  expect(upstreamReads).toBe(0);
  expect(await (await call("/health", "operator-grant")).json()).toMatchObject({ status: "ok", deployment });
  const query = `/metrics?view=nodes&${identity}`;
  expect(await (await call(query, "operator-grant")).json()).toEqual({ status: "success" });
  const logs = `/failures?start=1797220000000000000&end=1797220060000000000&${identity}`;
  expect((await call(`${logs}&query=raw`, "operator-grant")).status).toBe(400);
  expect(await (await call(logs, "operator-grant")).json()).toEqual([
    { timestamp: "1797220000000000001", service: "relay", code: "sync_document_failed", cause: "DatabaseError:40001" },
    { timestamp: "1797220000000000000", service: "relay", code: "service_operation_failed" },
  ]);
  observedEnvironment = "different-environment";
  expect((await call(query, "operator-grant")).status).toBe(502);
  observedEnvironment = "production";
  reflectReader = true;
  expect((await call(query, "operator-grant")).status).toBe(502);
  reflectReader = false;
  observedDeployment = "different-cloud";
  expect((await call(query, "operator-grant")).status).toBe(502);
});

function workspaceResponse(url: URL, previewOrigin?: string) {
  if (url.pathname.endsWith("/preview-grants")) return Response.json({}, { status: 201 });
  if (url.pathname.endsWith("/previews/web"))
    return Response.json({
      url: `https://${workspaceId.replaceAll("-", "")}-web.${previewOrigin}/.pc/open?token=fixture-only`,
      expires_at: new Date(Date.now() + 70_000).toISOString(),
    });
  return Response.json({ id: workspaceId, deadline_at: new Date(Date.now() + 90_000).toISOString() });
}

function principalResponse(url: URL, init: RequestInit | undefined, onKey: () => void) {
  if (url.pathname === "/v1/principals" && init?.method !== "POST") return Response.json({ items: [] });
  if (url.pathname === "/v1/principals" && init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    expect(body.scopes).not.toContain("admin");
    expect(body.scopes).not.toContain("templates:write");
    expect(body.templates).toEqual(["web-preview"]);
    return Response.json({ id: principalId, name: body.name, templates: body.templates }, { status: 201 });
  }
  if (url.pathname === `/v1/principals/${principalId}/keys`) {
    onKey();
    return Response.json({ token: "scoped-controller-key" }, { status: 201 });
  }
}

function fixture(previewOrigin?: string, allowLaunch = true, policyStatus = "ok", revokeOnKey = false) {
  let revoked = false;
  const calls: { url: string; token: string | null; body?: string }[] = [];
  const stub = (async (input: string | URL | Request, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : input;
    const url = new URL(raw);
    const token = new Headers(init?.headers).get("authorization");
    calls.push({ url: url.href, token, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.origin === new URL(managerOrigin).origin) {
      expect(url.href).toBe(`${managerOrigin}/v1/workspace-access/check`);
      if (revoked || token !== "Bearer workspace-grant") return Response.json({}, { status: 401 });
      return Response.json({
        accountId: "fixture-account",
        deviceId: "fixture-device",
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      });
    }
    if (url.pathname === "/readyz") return Response.json({ checks: { "policy-reconciliation": policyStatus } });
    const managed = principalResponse(url, init, () => {
      if (revokeOnKey) revoked = true;
    });
    if (managed) return managed;
    expect(token).toBe("Bearer scoped-controller-key");
    return workspaceResponse(url, previewOrigin);
  }) as typeof fetch;
  const gateway = createWorkspaceGateway(
    {
      managerOrigin,
      allowLaunch,
      ...(previewOrigin && { preview: { api: new URL(managerOrigin), views: new URL("https://views.fixture.net") } }),
      controller: {
        origin: controllerOrigin,
        operatorToken: "fixture-operator-key",
        issuer: managerOrigin,
        templates: ["web-preview"],
      },
    },
    stub,
  );
  const call = (path: string, init?: RequestInit) =>
    gateway(new Request(`https://workspaces.fixture.test${path}`, init));
  return {
    call,
    calls,
    revoke: () => {
      revoked = true;
    },
  };
}

test("limits the public surface to scoped workspace actions and rechecks authorization", async () => {
  const { call, calls, revoke } = fixture();
  const headers = { authorization: "Bearer workspace-grant" };

  expect((await call("/v1/principals", { headers })).status).toBe(404);
  expect((await call("/v1/workspaces")).status).toBe(401);
  expect(calls).toHaveLength(0);

  const created = await call("/v1/workspaces", {
    method: "POST",
    headers: { ...headers, "idempotency-key": "fixture-create" },
    body: JSON.stringify({
      external_id: "Preview",
      template: { name: "web-preview", version: "1.0.0" },
      metadata: { origin: "ignored" },
    }),
  });
  expect(created.status).toBe(200);
  expect(JSON.parse(calls.at(-1)!.body!)).toEqual({
    external_id: "Preview",
    template: { name: "web-preview", version: "1.0.0" },
    metadata: { purpose: "pocketcoder-lab" },
  });

  expect((await call(`/v1/workspaces/${workspaceId}/cancel`, { method: "POST", headers })).status).toBe(200);
  const upstreamCount = calls.filter(({ url }) => url.startsWith(controllerOrigin)).length;
  revoke();
  expect((await call(`/v1/workspaces/${workspaceId}`, { headers })).status).toBe(401);
  expect(calls.filter(({ url }) => url.startsWith(controllerOrigin))).toHaveLength(upstreamCount);
});

test("rejects unknown templates and controller action injection before issuing a controller credential", async () => {
  const { call, calls } = fixture();
  const response = await call("/v1/workspaces", {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant", "idempotency-key": "fixture-create" },
    body: JSON.stringify({ external_id: "Preview", template: { name: "privileged-test", version: "1.0.0" } }),
  });
  expect(response.status).toBe(403);
  expect(
    (await call(`/v1/workspaces/${workspaceId}/%2fkeys`, { headers: { authorization: "Bearer workspace-grant" } }))
      .status,
  ).toBe(404);
  expect(calls.filter(({ url }) => url.startsWith(controllerOrigin) && !url.endsWith("/readyz"))).toHaveLength(0);
});

test("opens a one-use invitation on the deployment view host with a bounded grant", async () => {
  const { call, calls } = fixture("views.fixture.net");
  const now = Date.now();
  const response = await call(`/v1/workspaces/${workspaceId}/previews/web`, {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant" },
    body: JSON.stringify({ session: { mode: "local" } }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  expect(new URL(body.url).hostname).toBe(`${workspaceId.replaceAll("-", "")}-web.views.fixture.net`);
  expect(Date.parse(body.expires_at) - now).toBeLessThan(61_000);
  const grant = JSON.parse(calls.find(({ url }) => url.endsWith("/preview-grants"))!.body!);
  expect(grant.previews).toEqual(["web"]);
  expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ session: { mode: "top_level" }, grantId: grant.id });
  expect(calls.find(({ url }) => url.endsWith("/preview-grants"))?.token).toBe(calls.at(-1)?.token);
});

test("rejects an invitation returned on a different deployment's view host", async () => {
  const { call } = fixture("views.other.test");
  const response = await call(`/v1/workspaces/${workspaceId}/previews/web`, {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant" },
  });
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("fixture-only");
});

test("refuses launch before the deployment enables an admission policy", async () => {
  const { call, calls } = fixture(undefined, false);
  const response = await call("/v1/workspaces", {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant", "idempotency-key": "fixture-create" },
    body: JSON.stringify({ external_id: "Preview", template: { name: "web-preview", version: "1.0.0" } }),
  });
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: "workspace.launch_unavailable" });
  expect(calls.filter(({ url }) => url.startsWith(controllerOrigin) && !url.endsWith("/readyz"))).toHaveLength(0);
});

test("refuses launch while the live controller lacks admission policy even with launch enabled", async () => {
  const { call, calls } = fixture(undefined, true, "disabled");
  const response = await call("/v1/workspaces", {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant", "idempotency-key": "fixture-create" },
    body: JSON.stringify({ external_id: "Preview", template: { name: "web-preview", version: "1.0.0" } }),
  });
  expect(response.status).toBe(503);
  expect(calls.filter(({ url }) => url.startsWith(controllerOrigin))).toEqual([
    { url: `${controllerOrigin}/readyz`, token: null, body: undefined },
  ]);
});

test("refuses a stop when the device is revoked while the controller prepares its credential", async () => {
  const { call, calls } = fixture(undefined, true, "ok", true);
  const response = await call(`/v1/workspaces/${workspaceId}/cancel`, {
    method: "POST",
    headers: { authorization: "Bearer workspace-grant" },
  });
  expect(response.status).toBe(401);
  expect(calls.some(({ url }) => url.endsWith("/cancel"))).toBe(false);
});
