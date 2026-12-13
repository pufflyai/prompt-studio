import { expect, test } from "bun:test";
import { createWorkspaceGateway } from "./gateway";

const managerOrigin = "https://accounts.fixture.test/accounts";
const controllerOrigin = "http://controller.fixture.test";
const workspaceId = "2aaea07d-92a5-4b52-870f-f882416517e4";
const principalId = "9ac44220-a5fc-451d-8415-184a3f031307";

function fixture() {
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
        expiresAt: new Date().toISOString(),
      });
    }
    if (url.pathname === "/v1/principals" && init?.method !== "POST") return Response.json({ items: [] });
    if (url.pathname === "/v1/principals" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      expect(body.scopes).not.toContain("admin");
      expect(body.scopes).not.toContain("templates:write");
      expect(body.templates).toEqual(["web-preview"]);
      return Response.json({ id: principalId, name: body.name }, { status: 201 });
    }
    if (url.pathname === `/v1/principals/${principalId}/keys`)
      return Response.json({ token: "scoped-controller-key" }, { status: 201 });
    expect(token).toBe("Bearer scoped-controller-key");
    return Response.json({ id: workspaceId });
  }) as typeof fetch;
  const gateway = createWorkspaceGateway(
    {
      managerOrigin,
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
  expect(calls.filter(({ url }) => url.startsWith(controllerOrigin))).toHaveLength(0);
});
