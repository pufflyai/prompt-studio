import { expect, test } from "bun:test";
import { createWorkspaceGateway } from "./gateway";

const id = "4ee84dc4-afed-400c-bdd9-ae8a34c80812";
const runner = {
  accountId: "team-operator",
  origin: "https://runner.example.test",
  token: "fixture-runner",
  testsVersion: "1.0.0",
  previewVersion: "1.2.0",
};

function fixture(enabled = true, allowLaunch = true, revoke = false, ready = true, oldPreview = false) {
  let checks = 0;
  const calls: { path: string; method?: string; body?: unknown; key: string | null }[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (url.hostname === "manager.example.test") {
      const accountId = headers.get("authorization")?.slice(7);
      if (accountId === "revoked" || (revoke && ++checks > 1)) return new Response(null, { status: 401 });
      return Response.json({ accountId, deviceId: "device", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    expect(url.origin).toBe(runner.origin);
    if (url.pathname === "/readyz")
      return Response.json({ checks: { "policy-reconciliation": ready ? "ok" : "disabled" } });
    if (url.pathname.includes("/previews/")) {
      const limit = Number(headers.get("x-pstdio-preview-deadline"));
      calls.push({ path: url.pathname, key: null });
      return Response.json({ expiresAt: new Date(oldPreview ? Date.now() + 600000 : limit).toISOString() });
    }
    expect(headers.get("authorization")).toBe("Bearer fixture-runner");
    calls.push({
      path: url.pathname + url.search,
      method: init?.method,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      key: headers.get("idempotency-key"),
    });
    return Response.json({ available: true });
  }) as typeof fetch;
  const gateway = createWorkspaceGateway(
    {
      managerOrigin: "https://manager.example.test/accounts",
      controller: {
        origin: "https://controller.example.test",
        operatorToken: "fixture-operator",
        issuer: "fixture",
        templates: ["development"],
      },
      allowLaunch,
      runner: enabled ? runner : undefined,
    },
    request,
  );
  const call = (path: string, body?: unknown, account = runner.accountId) =>
    gateway(
      new Request(`https://workspace.example.test/v1/workspaces/runner${path}`, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${account}`, "idempotency-key": "request-1" },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  return { call, calls };
}

test("only the configured Cloud account can use its dedicated runner", async () => {
  const { call, calls } = fixture();
  expect((await fixture(false).call("/status")).status).toBe(404);
  expect((await call("/status", undefined, "another")).status).toBe(403);
  expect((await call("/status", undefined, "revoked")).status).toBe(401);
  expect(calls).toHaveLength(0);
  const result = await call("/status");
  expect(await result.json()).toEqual({
    available: true,
    tests: { name: "remote-tests-branch", version: "1.0.0" },
    preview: { name: "prompt-studio-preview-branch", version: "1.2.0" },
  });
  expect(calls.map((c) => c.path)).toEqual(["/v1/kito-workflow/status"]);
});

test("signed-in runs use fixed templates and preserve the launch receipt and lifecycle routes", async () => {
  const { call, calls } = fixture();
  const body = {
    external_id: `remote-testing-${id}`,
    template: { name: "remote-tests-branch", version: "1.0.0" },
    metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
  };
  expect((await call("/workspaces", body)).status).toBe(200);
  const disabled = fixture(true, true, false, false);
  expect((await disabled.call("/workspaces", body)).status).toBe(503);
  const blocked = await disabled.call(`/workspaces/${id}/requests`, {
    requestId: id,
    conversationId: id,
    message: "test",
    files: [],
  });
  expect(blocked.status).toBe(503);
  expect(await blocked.json()).toMatchObject({ error: { code: "runner.admission_paused" } });
  expect(disabled.calls).toHaveLength(0);
  expect((await disabled.call(`/workspaces/${id}/cancel`, {})).status).toBe(200);
  const revoked = fixture(true, true, true);
  expect((await revoked.call("/workspaces", body)).status).toBe(401);
  expect(revoked.calls).toHaveLength(0);
  expect(calls[0]).toMatchObject({ key: "request-1", body });
  expect((await call("/workspaces", { ...body, template: { ...body.template, version: "2" } })).status).toBe(400);
  expect((await fixture(true, false).call("/workspaces", body)).status).toBe(503);
  expect((await call("/templates", {})).status).toBe(404);
  for (const [path, data] of [
    ["/workspaces?limit=100", undefined],
    [`/workspaces/${id}/changes?after=1&wait=30`, undefined],
    [`/workspaces/${id}/requests`, { requestId: id, conversationId: id, message: "test", files: [] }],
    [`/workspaces/${id}/requests/${id}?conversationId=${id}`, undefined],
    [`/workspaces/${id}/executions/${id}/cancel`, {}],
    [`/workspaces/${id}/cancel`, {}],
    ["/kito-workflow/storage/urls", { action: "upload-source", runId: id, seconds: 300 }],
    [`/kito-workflow/previews/${id}`, {}],
  ] as const) {
    expect((await call(path, data)).status).toBe(200);
    expect(calls.at(-1)?.path).toBe(`/v1${path}`);
  }
  expect(calls).toHaveLength(9);
});

test("preview invitations cannot exceed the signed-in lease", async () => {
  const path = `/kito-workflow/previews/${id}`;
  const response = await fixture().call(path, {});
  const grant = (await response.json()) as { expiresAt: string };
  expect(Date.parse(grant.expiresAt)).toBeGreaterThan(Date.now());
  expect(Date.parse(grant.expiresAt)).toBeLessThanOrEqual(Date.now() + 60000);
  expect((await fixture(true, true, false, true, true).call(path, {})).status).toBe(502);
});
