import { expect, test } from "bun:test";
import { createWorkspaceGateway } from "./gateway";
import { openWorkspacePreview } from "./preview";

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
    if (url.pathname === "/accounts/v1/workspace-access/users") {
      expect(headers.get("authorization")).toBe("Bearer operator-grant");
      expect(url.search).toBe("?cursor=abc");
      expect(init?.method).toBe("POST");
      return Response.json({ items: [], nextCursor: null });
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
    const query = url.searchParams.get("query");
    if (url.pathname === "/prometheus/api/v1/query_range") {
      expect(query).toContain('pstdio_gke_node_labels{environment="production"}');
      expect(query).toStartWith("count by(label_node_kubernetes_io_instance_type,label_topology_kubernetes_io_region,");
    } else {
      expect(url.pathname).toBe("/prometheus/api/v1/query");
      expect(query).toContain('kube_node_status_condition{environment="production",condition="Ready",status="true"}');
    }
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
  expect((await call("/users", "viewer-grant")).status).toBe(403);
  expect(await (await call("/users?cursor=abc", "operator-grant")).json()).toEqual({ items: [], nextCursor: null });
  expect(upstreamReads).toBe(0);
  expect(await (await call("/health", "operator-grant")).json()).toMatchObject({ status: "ok", deployment });
  const query = `/metrics?view=nodes&${identity}`;
  expect(await (await call(query, "operator-grant")).json()).toEqual({ status: "success" });
  const instances = `/metrics?view=gke-instances&start=1797220000&end=1797223600&step=30&${identity}`;
  expect((await call(instances, "viewer-grant")).status).toBe(403);
  expect(await (await call(instances, "operator-grant")).json()).toEqual({ status: "success" });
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

function workspaceResponse(url: URL, deadline: string, previewOrigin?: string) {
  if (url.pathname.endsWith("/previews")) return Response.json([{ name: "web" }]);
  if (url.pathname.endsWith("/preview-grants")) return Response.json({}, { status: 201 });
  if (url.pathname.endsWith("/previews/web"))
    return Response.json({
      url: `https://${workspaceId.replaceAll("-", "")}-web.${previewOrigin}/.pc/open?token=fixture-only`,
      expires_at: new Date(Date.now() + 10_800_000).toISOString(),
    });
  return Response.json({
    state: "ready",
    id: workspaceId,
    external_id: `pstdio-preview-${job.runId}`,
    deadline_at: deadline,
  });
}

function principalResponse(url: URL, init: RequestInit | undefined, onKey: () => void) {
  if (url.pathname === "/v1/principals" && init?.method !== "POST") return Response.json({ items: [] });
  if (url.pathname === "/v1/principals" && init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    expect(body.scopes).not.toContain("admin");
    expect(body.scopes).not.toContain("templates:write");
    expect(body.templates).toContain("web-preview");
    return Response.json({ id: principalId, name: body.name, templates: body.templates }, { status: 201 });
  }
  if (url.pathname === `/v1/principals/${principalId}/keys`) {
    onKey();
    if (JSON.parse(String(init?.body)).scopes.join() === "previews:open")
      return Response.json({ token: "preview-key", key: { id: workspaceId } }, { status: 201 });
    return Response.json({ token: "scoped-controller-key" }, { status: 201 });
  }
}

// Only preview grants and invitations use the preview-only key.
const controllerKey = (url: URL) =>
  /\/(preview-grants|previews\/web)$/.test(url.pathname) ? "preview-key" : "scoped-controller-key";

function publishedRuntime(body: string, versions: Set<string>) {
  const { manifest } = JSON.parse(body);
  const version = manifest.spec.version;
  const existing = versions.has(version);
  versions.add(version);
  return Response.json(
    { name: manifest.metadata.name, version, status: existing ? "available" : "active" },
    { status: existing ? 200 : 201 },
  );
}

function fixture(
  previewOrigin?: string,
  allowLaunch = true,
  policyStatus = "ok",
  revokeOnKey = false,
  jobs?: Parameters<typeof createWorkspaceGateway>[0]["jobs"],
) {
  const deadline = new Date(Date.now() + 7_200_000).toISOString();
  let revoked = false;
  const versions = new Set<string>();
  const launches = new Map<string, object>();
  function handleLaunch(url: URL, init?: RequestInit) {
    if (url.pathname !== "/v1/workspaces") return;
    if (init?.method === "POST") {
      const { metadata, external_id, template } = JSON.parse(String(init.body));
      if (launches.has(external_id)) return Response.json({ error: { code: "idempotency.conflict" } }, { status: 409 });
      launches.set(external_id, { id: workspaceId, external_id, metadata, template });
    } else if (url.searchParams.has("external_id"))
      return Response.json({ items: [launches.get(url.searchParams.get("external_id")!)], next_cursor: null });
  }
  function managerResponse(url: URL, token: string | null) {
    if (url.pathname.endsWith("/preview-keys")) return Response.json({ registered: true });
    expect(url.href).toBe(`${managerOrigin}/v1/workspace-access/check`);
    if (revoked || (token !== "Bearer workspace-grant" && token !== "Bearer viewer-grant"))
      return Response.json({}, { status: 401 });
    return Response.json({
      enrollment: "fixture",
      previewPath: token === "Bearer viewer-grant" ? `/v1/workspaces/${workspaceId}/previews/web` : undefined,
      accountId: "fixture-account",
      deviceId: "fixture-device",
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
  }

  const calls: { url: string; token: string | null; body?: string }[] = [];
  const stub = (async (input: string | URL | Request, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : input;
    const url = new URL(raw);
    const token = new Headers(init?.headers).get("authorization");
    calls.push({ url: url.href, token, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.origin === new URL(managerOrigin).origin) return managerResponse(url, token);
    if (url.pathname === "/readyz") return Response.json({ checks: { "policy-reconciliation": policyStatus } });
    const managed = principalResponse(url, init, () => {
      if (revokeOnKey) revoked = true;
    });
    if (managed) return managed;
    if (url.pathname === "/v1/templates" && init?.method === "POST") {
      expect(token).toBe("Bearer fixture-operator-key");
      return publishedRuntime(String(init.body), versions);
    }
    expect(token).toBe(`Bearer ${controllerKey(url)}`);
    if (url.pathname === "/v1/templates")
      return Response.json({
        items: [{ name: "web-preview" }, ...[...versions].map((version) => ({ name: "workspace-job", version }))],
        next_cursor: "next",
      });
    return handleLaunch(url, init) ?? workspaceResponse(url, deadline, previewOrigin);
  }) as typeof fetch;
  const gateway = createWorkspaceGateway(
    {
      managerOrigin,
      jobs,
      allowLaunch,
      previewServiceToken: "fixture-service",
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
    deadline,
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

test("generates the same account link without minting an invitation", async () => {
  const { call, calls, deadline } = fixture("views.fixture.net");
  const open = async () => (await call(`/v1/workspaces/${workspaceId}/previews/web`, launch({}))).json();
  const first = await open();
  expect(first.url).toStartWith(`${managerOrigin}/v1/preview/${workspaceId}/web/`);
  expect(new URL(first.url).search).toBe("");
  expect(first.expires_at).toBe(deadline);
  expect(await open()).toEqual(first);
  expect(calls.some(({ url }) => url.endsWith("/preview-grants"))).toBe(false);
});

test("a viewer grant cannot read, stop or open another preview", async () => {
  const { call, calls } = fixture("views.fixture.net");
  const headers = { authorization: "Bearer viewer-grant" };
  for (const [method, path] of [
    ["GET", ""],
    ["POST", "/cancel"],
    ["POST", "/previews/other"],
  ]) {
    expect((await call(`/v1/workspaces/${workspaceId}${path}`, { method, headers })).status).toBe(403);
  }
  expect(calls.every(({ url }) => url.endsWith("/workspace-access/check"))).toBe(true);
});

test("opens a one-use invitation on the deployment view host with a bounded grant", async () => {
  const { call, calls, deadline } = fixture("views.fixture.net");
  const now = Date.now();
  const response = await call(`/v1/workspaces/${workspaceId}/previews/web`, {
    method: "POST",
    headers: { authorization: "Bearer viewer-grant" },
    body: JSON.stringify({ session: { mode: "local" } }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  expect(new URL(body.url).hostname).toBe(`${workspaceId.replaceAll("-", "")}-web.views.fixture.net`);
  const keys = calls.filter(({ url }) => url.endsWith("/keys")).map(({ body }) => JSON.parse(body!));
  expect(keys).toHaveLength(2);
  expect(Date.parse(keys[0].expires_at)).toBeLessThanOrEqual(now + 301_000);
  expect(keys[1]).toMatchObject({ scopes: ["previews:open"], expires_at: deadline });
  expect(body.expires_at).toBe(deadline);
  const registration = calls.findIndex(({ url }) => url.endsWith("/preview-keys"));
  expect(registration).toBeGreaterThan(0);
  expect(registration).toBeLessThan(calls.findIndex(({ url }) => url.endsWith("/preview-grants")));
  expect(calls[registration].token).toBe("Bearer fixture-service");
  expect(JSON.parse(calls[registration].body!)).toMatchObject({
    principalId,
    keyId: workspaceId,
    expiresAt: deadline,
    grant: "viewer-grant",
  });
  const grant = JSON.parse(calls.find(({ url }) => url.endsWith("/preview-grants"))!.body!);
  expect(grant.lifetime).toBe("ceiling");
  expect(grant.previews).toEqual(["web"]);
  expect(grant.ceilingAt).toBe(body.expires_at);
  expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ session: { mode: "top_level" }, grantId: grant.id });
  expect(calls.find(({ url }) => url.endsWith("/preview-grants"))?.token).toBe(calls.at(-1)?.token);
});

test("rejects an invitation returned on a different deployment's view host", async () => {
  const { call } = fixture("views.other.test");
  const response = await call(`/v1/workspaces/${workspaceId}/previews/web`, {
    method: "POST",
    headers: { authorization: "Bearer viewer-grant" },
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

const jobs = {
  previewReady: async () => true,
  policy: {
    image: `registry.example/tools@sha256:${"a".repeat(64)}`,
    maxCpu: 4,
    maxMemoryGiB: 8,
    maxDiskGiB: 32,
    previewOrigin: "https://views.fixture.net",
  },
  sign: (owner: string, runId: string, object: string, method: string) =>
    `https://store.example/${owner}/${runId}/${object}?method=${method}`,
};
const job = {
  runId: crypto.randomUUID(),
  projectId: "one",
  command: "python -m http.server 3000",
  timeoutSeconds: 120,
  revision: "a".repeat(40),
  sha256: "b".repeat(64),
  template: { name: "docs-site", cpu: "1", memory: "1Gi", diskGiB: 3, port: 3000 },
  kind: "preview",
};
const launch = (body: unknown) => ({
  method: "POST",
  headers: { authorization: "Bearer workspace-grant", "idempotency-key": job.runId },
  body: JSON.stringify(body),
});
test("project jobs create ordinary account workspaces with scoped source and result transfers", async () => {
  const { call, calls } = fixture("views.fixture.net", true, "ok", false, jobs);
  const response = await call("/v1/workspaces/jobs", launch(job));
  expect(response.status).toBe(200);
  expect(calls.at(-1)?.url).toBe(`${controllerOrigin}/v1/workspaces`);
  const payload = JSON.parse(calls.at(-1)!.body!);
  expect(payload.metadata).toMatchObject({
    purpose: "pstdio-preview",
    pstdio_cloud_workspaces_project_id: "one",
    revision: job.revision,
  });
  const published = JSON.parse(calls.find((c) => c.url.endsWith("/v1/templates"))!.body!).manifest;
  expect(published.spec.previews.web.port).toBe(3000);
  expect(published.spec.resources.cpu).toBe("1");
  expect(published.spec.image).toBe(jobs.policy.image);
  expect(JSON.stringify(published)).not.toContain("docs-site");
  expect(JSON.stringify(published)).not.toContain(job.command);
  expect(payload.template).toEqual({ name: "workspace-job", version: published.spec.version });
  expect(payload.metadata.project_template).toBe("docs-site");
  expect(payload.launch_input.ready.url).toEndWith("/ready?method=PUT");
  expect(payload.launch_input.command).toBe(job.command);
  expect(payload.launch_input.source.url).toContain(`/fixture-account/${job.runId}/source?method=GET`);
  expect(payload.launch_input.log.url).toEndWith("/log?method=PUT");
  expect(payload.launch_input.result.url).toEndWith("/result?method=PUT");
  expect(JSON.stringify(payload.metadata)).not.toContain("https://");
  expect((await call(`/v1/workspaces/${workspaceId}/previews/web`, launch({}))).status).toBe(200);
});
test("jobs respect admission, deployment limits, project purpose and device revocation", async () => {
  const path = "/v1/workspaces/jobs";
  const { call } = fixture("views.fixture.net", true, "ok", false, jobs);
  for (const body of [
    { ...job, kind: "tests" },
    ...[
      { image: "other" },
      { port: 9222 },
      { cpu: "4001m" },
      { memory: "8193Mi" },
      { diskGiB: 33 },
      { cpu: "0" },
      { memory: "1GB" },
    ].map((value) => ({ ...job, template: { ...job.template, ...value } })),
  ])
    expect((await call(path, launch(body))).status).toBe(400);
  expect((await call(path, launch({ ...job, source: { url: "https://other.invalid" } }))).status).toBe(400);
  expect((await fixture("views.fixture.net", false, "ok", false, jobs).call(path, launch(job))).status).toBe(503);
  expect((await fixture("views.fixture.net", true, "ok", true, jobs).call(path, launch(job))).status).toBe(401);
});
test("signed transfers only upload source or read this account's log and result", async () => {
  const { call } = fixture("views.fixture.net", true, "ok", false, jobs);
  const transfer = (object: string) => call("/v1/workspaces/transfers", launch({ runId: job.runId, object }));
  expect((await (await transfer("source")).json()).url).toEndWith("/source?method=PUT");
  expect((await (await transfer("log")).json()).url).toEndWith("/log?method=GET");
  expect((await transfer("../another-project")).status).toBe(400);
});

test("a preview grant waits for the application port", async () => {
  const { call, calls } = fixture("views.fixture.net", true, "ok", false, { ...jobs, previewReady: async () => false });
  expect((await call(`/v1/workspaces/${workspaceId}/previews/web`, launch({}))).status).toBe(409);
  expect(calls.some((c) => c.url.endsWith("/preview-grants"))).toBe(false);
});

import { workspaceJobs } from "./jobs";

test("the storage signer isolates accounts and signs only the requested object", () => {
  const signer = workspaceJobs({
    policy: jobs.policy,
    endpoint: "https://objects.example.test",
    region: "us-east-1",
    bucket: "workspaces",
    accessKeyId: "fixture",
    secretAccessKey: "fixture-only",
  });
  const source = new URL(signer.sign("account-one", job.runId, "source", "PUT", 600));
  expect(source.protocol).toBe("https:");
  expect(source.pathname).toEndWith(`/${job.runId}/source`);
  expect(source.searchParams.get("X-Amz-Expires")).toBe("600");
  expect(source.pathname).not.toContain("account-one");
  expect(new URL(signer.sign("account-two", job.runId, "source", "PUT", 600)).pathname).not.toBe(source.pathname);
});

test("two unrelated projects supply their own templates without changing the deployment", async () => {
  const { call, calls } = fixture("views.fixture.net", true, "ok", false, jobs);
  const status = await call("/v1/workspaces/jobs", { headers: { authorization: "Bearer workspace-grant" } });
  expect(await status.json()).toEqual({
    available: true,
    preview: true,
    limits: { maxCpu: 4, maxMemoryGiB: 8, maxDiskGiB: 32 },
  });
  for (const name of ["docs-build", "calculator-ci"]) {
    const runId = crypto.randomUUID();
    const request = launch({
      ...job,
      runId,
      kind: "tests",
      projectId: name,
      template: { name, cpu: "500m", memory: "512Mi", diskGiB: 2 },
    });
    request.headers["idempotency-key"] = runId;
    expect((await call("/v1/workspaces/jobs", request)).status).toBe(200);
  }
  const launches = calls.filter((c) => c.url.endsWith("/v1/workspaces")).map((c) => JSON.parse(c.body!));
  expect(launches[0].template).toEqual(launches[1].template);
  expect(launches.map((c) => c.metadata.project_template)).toEqual(["docs-build", "calculator-ci"]);
  expect(calls.filter((c) => c.url.endsWith("/v1/templates")).every((c) => !c.body?.includes("docs-build"))).toBe(true);
});

test("launching a project never adds a manual launch option to the public template catalog", async () => {
  const { call } = fixture("views.fixture.net", true, "ok", false, jobs);
  expect((await call("/v1/workspaces/jobs", launch(job))).status).toBe(200);
  const headers = { authorization: "Bearer workspace-grant" };
  const page = await call("/v1/templates?limit=2", { headers });
  expect(await page.json()).toEqual({ items: [{ name: "web-preview" }], next_cursor: "next" });
  expect((await call("/v1/templates/workspace-job", { headers })).status).toBe(404);
});

test("replayed launches recover the original job even after the transfer signatures change", async () => {
  let generation = 0;
  const { call } = fixture("views.fixture.net", true, "ok", false, {
    ...jobs,
    sign: () => `https://store.example/signed/${generation++}`,
  });
  const submit = (command: string) => call("/v1/workspaces/jobs", launch({ ...job, command }));
  expect((await submit(job.command)).status).toBe(200);
  const retry = await submit(job.command);
  expect(retry.status).toBe(200);
  expect((await retry.json()).id).toBe(workspaceId);
  expect((await submit("make serve")).status).toBe(409);
});

test.each(["workspace", "invitation", "expired workspace"])("bounds preview access by the %s", async (limit) => {
  const deadline = Date.now() + (limit === "expired workspace" ? -1 : 7_200_000);
  const invitation = limit === "invitation" ? Date.now() + 600_000 : deadline + 60_000;
  const keys: number[] = [];
  let grant: { ceilingAt?: string; lifetime?: string } = {};
  const controller = async (path: string, init?: RequestInit) => {
    if (path.endsWith("/preview-grants")) {
      grant = JSON.parse(String(init?.body));
      return Response.json({}, { status: 201 });
    }
    if (path.endsWith("/previews/web"))
      return Response.json({
        url: `https://${workspaceId.replaceAll("-", "")}-web.views.fixture.net/.pc/open?token=fixture-only`,
        expires_at: new Date(invitation).toISOString(),
      });
    return Response.json({ state: "ready", deadline_at: new Date(deadline).toISOString() });
  };
  const response = await openWorkspacePreview({
    origins: { api: new URL(managerOrigin), views: new URL("https://views.fixture.net") },
    identity: { accountId: "account", deviceId: "device" },
    workspaceId,
    name: "web",
    signal: new AbortController().signal,
    request: controller,
    async previewRequest(expires) {
      keys.push(expires);
      return controller;
    },
  });
  if (limit === "expired workspace") {
    expect(response.status).toBe(409);
    expect(keys).toEqual([]);
    return;
  }
  expect(keys).toEqual([deadline]);
  expect(grant).toMatchObject({ ceilingAt: new Date(deadline).toISOString(), lifetime: "ceiling" });
  expect(Date.parse((await response.json()).expires_at)).toBe(Math.min(deadline, invitation));
});

test("hard admission blocks stop discovery and uploads but allow recovery of existing results", async () => {
  let blocked = false;
  const { call, calls } = fixture("views.fixture.net", true, "ok", false, {
    ...jobs,
    budgetBlock: async () => (blocked ? "exhausted" : undefined),
  });
  const path = "/v1/workspaces/jobs";
  const headers = { authorization: "Bearer workspace-grant" };
  const transfer = (object: string) => call("/v1/workspaces/transfers", launch({ runId: job.runId, object }));
  expect((await call(path, launch(job))).status).toBe(200);
  blocked = true;
  const discovery = await call(path, { headers });
  expect(discovery.status).toBe(503);
  expect(await discovery.json()).toMatchObject({
    error: { code: "runner.admission_paused", message: expect.stringContaining("monthly") },
  });
  expect((await transfer("source")).status).toBe(503);
  expect((await transfer("result")).status).toBe(200);
  expect((await transfer("log")).status).toBe(200);
  const retry = await call(path, launch(job));
  expect((await retry.json()).id).toBe(workspaceId);
  expect((await call(path, launch({ ...job, command: "different" }))).status).not.toBe(200);
  expect(calls.filter((c) => c.url.endsWith("/v1/workspaces") && c.body)).toHaveLength(1);
  blocked = false;
  expect((await call(path, { headers })).status).toBe(200);
});

test("no job enters the queue if admission closes after upload", async () => {
  const { call, calls } = fixture("views.fixture.net", true, "ok", false, {
    ...jobs,
    budgetBlock: async () => "overdue",
  });
  const response = await call("/v1/workspaces/jobs", launch(job));
  expect(response.status).toBe(503);
  expect((await response.json()).error.message).toContain("cleanup");
  expect(calls.some((c) => c.url.endsWith("/v1/workspaces") && c.body)).toBe(false);
});
