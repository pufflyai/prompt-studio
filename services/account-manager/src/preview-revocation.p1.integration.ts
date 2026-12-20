import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { SQL } from "bun";
import { parseManagerAuthConfig } from "./auth-config";
import { createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";
import { createWorkspaceGateway } from "./workspaces/gateway";
import { revokePendingPreviews, startPreviewRevocations } from "./workspaces/preview-revocation";

const fixture = createAuthorityFixture(implementation);
// Creating two databases and migrating the manager can exceed Bun’s 5s default on shared runners.
beforeAll(() => fixture.initialize(), 20_000);
afterAll(() => fixture.close());
const workspaceId = crypto.randomUUID();
const principalId = crypto.randomUUID();
const deadline = new Date(Date.now() + 3600000).toISOString();
const views = new URL("https://views.example.test");
const controller = {
  origin: "http://controller.test",
  issuer: "https://auth.fixture.test",
  operatorToken: "fixture-operator",
  templates: ["web"],
};

test("service credentials must fit a bearer header", () => {
  for (const suffix of [" space", "\n", "🔑"]) {
    expect(() =>
      parseManagerAuthConfig({
        ...authenticationConfig(fixture.databaseUrl),
        previewServiceToken: crypto.randomUUID() + suffix,
      }),
    ).toThrow();
  }
});

test("fresh revocations bypass a backlog of failed deletes", async () => {
  const db = new SQL(fixture.databaseUrl);
  const config = authenticationConfig(fixture.databaseUrl);
  const previewServiceToken = crypto.randomUUID();
  const auth = implementation.createManagerAuthentication({
    ...config,
    workspaceApiBaseUrl: "https://workspaces.example.test",
    previewServiceToken,
  });
  const manager = implementation.createManagerHandler(auth, config.origin);
  const service = { controller, previewServiceToken, managerOrigin: config.origin };
  const fresh = crypto.randomUUID();
  let delivered = false;
  let recovered = false;
  const retried = new Set<string>();
  const transport = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.method !== "DELETE") return manager(request);
    if (request.url.endsWith(fresh)) delivered = true;
    else if (!recovered) return new Response(null, { status: 503 });
    else retried.add(request.url);
    return Response.json({ revoked: true });
  }) as typeof fetch;
  try {
    await db`INSERT INTO manager_preview_keys ("keyId","principalId","accountId","deviceId","expiresAt","revokeRequestedAt")
      SELECT gen_random_uuid(),gen_random_uuid(),'backlog','device',now()+interval '1 hour',now() FROM generate_series(1,96)`;
    for (let i = 0; i < 3; i++) expect(await revokePendingPreviews(service, transport)).toBe(32);
    await db`INSERT INTO manager_preview_keys ("keyId","principalId","accountId","deviceId","expiresAt","revokeRequestedAt")
      VALUES (${fresh},gen_random_uuid(),'backlog','device',now()+interval '1 hour',now())`;
    const timer = startPreviewRevocations(service, transport);
    try {
      const until = Date.now() + 2500;
      while (!delivered && Date.now() < until) await Bun.sleep(50);
      expect(delivered).toBe(true);
      recovered = true;
      const deadline = Date.now() + 3500;
      while (retried.size < 96 && Date.now() < deadline) await Bun.sleep(50);
      expect(retried.size).toBe(96);
    } finally {
      clearInterval(timer);
    }
  } finally {
    await db`DELETE FROM manager_preview_keys WHERE "accountId"='backlog'`;
    await Promise.all([db.close(), auth.close()]);
  }
}, 10000);

// PocketCoder binds each invitation and subsequent cookie to the issuing machine key.
function controllerFixture() {
  const tokens = new Map<string, string>();
  const invitations = new Map<string, string>();
  const cookies = new Map<string, string>();
  const revoked = new Set<string>();
  let unavailable = false;
  const issued: string[] = [];
  function handle(request: Request) {
    const url = new URL(request.url);
    const token = request.headers.get("authorization")?.slice(7) ?? "";
    if (url.pathname === "/v1/principals")
      return Response.json(
        { items: [], name: "fixture", id: principalId, templates: ["web"] },
        { status: request.method === "POST" ? 201 : 200 },
      );
    if (url.pathname.endsWith("/keys")) {
      const id = crypto.randomUUID();
      const token = crypto.randomUUID();
      tokens.set(token, id);
      issued.push(id);
      return Response.json({ key: { id }, token });
    }
    if (request.method === "DELETE") {
      if (unavailable) return new Response(null, { status: 503 });
      expect(token).toBe(controller.operatorToken);
      expect(url.pathname).toStartWith(`/v1/principals/${principalId}/keys/`);
      revoked.add(url.pathname.split("/").at(-1)!);
      return Response.json({ revoked: true });
    }
    const key = tokens.get(token);
    if (!key || revoked.has(key)) return new Response(null, { status: 401 });
    if (url.pathname.endsWith("/previews/web")) {
      const invitation = crypto.randomUUID();
      invitations.set(invitation, key);
      return Response.json({
        url: `https://${workspaceId.replaceAll("-", "")}-web.${views.hostname}/.pc/open?token=${invitation}`,
        expires_at: deadline,
      });
    }
    return Response.json({ deadline_at: deadline });
  }
  return {
    handle,
    lastKeyRevoked: () => revoked.has(issued.at(-1)!),
    setUnavailable(value: boolean) {
      unavailable = value;
    },
    exchange(invitation: string) {
      const key = invitations.get(invitation);
      if (!key || revoked.has(key)) throw new Error("Invalid invitation");
      invitations.delete(invitation);
      const cookie = crypto.randomUUID();
      cookies.set(cookie, key);
      return cookie;
    },
    read(cookie: string) {
      const key = cookies.get(cookie);
      return key && !revoked.has(key) ? 200 : 401;
    },
  };
}

test("open preview cookies follow device removal and account disable across worker restarts", async () => {
  const owner = fixture.owner();
  const config = authenticationConfig(fixture.databaseUrl);
  const previewServiceToken = crypto.randomUUID();
  const auth = implementation.createManagerAuthentication({
    ...config,
    workspaceApiBaseUrl: "https://workspaces.example.test",
    previewServiceToken,
  });
  const manager = implementation.createManagerHandler(auth, config.origin);
  const upstream = controllerFixture();
  let beforeRegistration: (() => Promise<void>) | undefined;
  const transport = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url.endsWith("/preview-keys") && beforeRegistration) await beforeRegistration();
    return new URL(request.url).origin === config.origin ? manager(request) : upstream.handle(request);
  }) as typeof fetch;
  const service = { controller, previewServiceToken, managerOrigin: config.origin };
  const gateway = createWorkspaceGateway(
    { ...service, allowLaunch: false, preview: { api: new URL(config.origin), views } },
    transport,
  );
  async function invite(device: { deviceId: string; token: string }, client = gateway) {
    const { access_token } = await auth.workspaceAccess!.issue(device.token, device.deviceId);
    const result = await client(
      new Request(`https://workspaces.example.test/v1/workspaces/${workspaceId}/previews/web`, {
        method: "POST",
        headers: { authorization: `Bearer ${access_token}` },
      }),
    );
    return result;
  }
  async function open(device: { deviceId: string; token: string }) {
    const result = await invite(device);
    expect(result.status).toBe(200);
    return upstream.exchange(new URL((await result.json()).url).searchParams.get("token")!);
  }
  try {
    const accountId = await provisionAccount(owner, false);
    const first = await owner.registerDevice({ accountId, ...deviceProfile() });
    const second = await owner.registerDevice({ accountId, ...deviceProfile() });
    const a = await open(first);
    const b = await open(second);
    const c = await open(second);
    const d = await open(
      await owner.registerDevice({ accountId: await provisionAccount(owner, false), ...deviceProfile() }),
    );
    const status = () => [a, b, c, d].map(upstream.read);
    expect(status()).toEqual([200, 200, 200, 200]);
    beforeRegistration = async () => {
      await owner.removeDevice({ accountId, deviceId: first.deviceId });
    };
    expect((await invite(first)).status).toBe(401);
    expect(upstream.lastKeyRevoked()).toBe(true);
    beforeRegistration = undefined;
    // Simulate a deployment with a mismatched service token while the user grant is valid.
    const unavailable = createWorkspaceGateway(
      {
        ...service,
        previewServiceToken: crypto.randomUUID(),
        allowLaunch: false,
        preview: { api: new URL(config.origin), views },
      },
      transport,
    );
    expect((await invite(second, unavailable)).status).toBe(503);
    expect(upstream.lastKeyRevoked()).toBe(true);
    await owner.registerDevice({ accountId, ...deviceProfile(first.deviceId) });
    upstream.setUnavailable(true);
    expect(await revokePendingPreviews(service, transport)).toBe(1);
    expect(status()).toEqual([200, 200, 200, 200]);
    upstream.setUnavailable(false);
    const timer = startPreviewRevocations(service, transport);
    try {
      const until = Date.now() + 3000;
      while (upstream.read(a) === 200 && Date.now() < until) await Bun.sleep(50);
      expect(status()).toEqual([401, 200, 200, 200]);
    } finally {
      clearInterval(timer);
    }
    await owner.disable({ accountId, requestId: "disable" });
    await expect(
      revokePendingPreviews({ ...service, previewServiceToken: crypto.randomUUID() }, transport),
    ).rejects.toThrow();
    expect(await revokePendingPreviews(service, transport)).toBe(2);
    expect(status()).toEqual([401, 401, 401, 200]);
    expect(await revokePendingPreviews(service, transport)).toBe(0);
  } finally {
    await Promise.all([auth.close(), owner.close()]);
  }
}, 15000);

async function expectRevoked(read: () => Promise<number>) {
  const deadline = Date.now() + 4000;
  let status = await read();
  while (status === 200 && Date.now() < deadline) {
    await Bun.sleep(75);
    status = await read();
  }
  expect(status).toBe(401);
}

// The external controller checkout is available for deployment verification (see infra/helm/README.md).
if (process.env.POCKETCODER_SRC) {
  const { createPreviewFlow } = await import(
    `${process.env.POCKETCODER_SRC}/packages/server/src/previews/preview-flow-fixture.ts`
  );
  test("PocketCoder top-level cookies end selectively after removal and disable", async () => {
    const owner = fixture.owner();
    const accountId = await provisionAccount(owner, false);
    const config = authenticationConfig(fixture.databaseUrl);
    const previewServiceToken = crypto.randomUUID();
    const auth = implementation.createManagerAuthentication({
      ...config,
      workspaceApiBaseUrl: "https://api.example.org",
      previewServiceToken,
    });
    let manager = implementation.createManagerHandler(auth, config.origin);
    const imported = createAuthorityFixture(implementation);
    await imported.initialize();
    const restored = imported.owner();
    const recoveredAuth = implementation.createManagerAuthentication({
      ...config,
      databaseUrl: imported.databaseUrl,
      workspaceApiBaseUrl: "https://api.example.org",
      previewServiceToken,
    });
    const flow = await createPreviewFlow();
    const { server, baseUrl, workspace, publicViews } = flow;
    const { principal } = await server.store.getMachineKeyWithPrincipal(server.keyId);
    await server.store.updatePrincipal(
      principal.id,
      [...principal.scopes, "keys:write", "keys:read"],
      principal.templateNames,
    );
    const service = {
      managerOrigin: config.origin,
      previewServiceToken,
      controller: { origin: baseUrl, issuer: config.origin, operatorToken: server.token, templates: ["fixture-echo"] },
    };
    const transport = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input);
      if (url.origin === config.origin) return manager(new Request(input, init));
      // Map the pre-created fixture workspace to the enrolled account.
      if (url.pathname === "/v1/principals")
        return Response.json({
          items: [
            {
              id: principal.id,
              name:
                "pstdio-cloud-" +
                createHash("sha256")
                  .update(JSON.stringify([config.origin, accountId]))
                  .digest("hex"),
              templates: principal.templateNames,
            },
          ],
        });
      return fetch(input, init);
    }) as typeof fetch;
    const gateway = createWorkspaceGateway(
      {
        ...service,
        allowLaunch: false,
        preview: { api: new URL(publicViews.apiOrigin), views: new URL(publicViews.origin) },
      },
      transport,
    );
    const timer = startPreviewRevocations(service, transport);
    try {
      for (let i = 0; i < 100 && (await server.store.getWorkspace(workspace.id)).state !== "ready"; i++)
        await Bun.sleep(50);
      async function open(device: { token: string; deviceId: string }) {
        const { access_token } = await auth.workspaceAccess!.issue(device.token, device.deviceId);
        const res = await gateway(
          new Request(`${publicViews.apiOrigin}/v1/workspaces/${workspace.id}/previews/web`, {
            method: "POST",
            headers: { authorization: `Bearer ${access_token}` },
          }),
        );
        expect(res.status).toBe(200);
        const url = new URL((await res.json()).url);
        const headers = { host: url.host, "x-forwarded-host": url.host, "x-forwarded-proto": "https" };
        const exchange = await fetch(baseUrl + url.pathname + url.search, { headers, redirect: "manual" });
        expect(exchange.status).toBe(303);
        const cookie = exchange.headers.get("set-cookie")!.split(";")[0]!;
        return async () => {
          const page = await fetch(`${baseUrl}/`, { headers: { ...headers, cookie } });
          await page.body?.cancel();
          return page.status;
        };
      }
      const first = await owner.registerDevice({ accountId, ...deviceProfile() });
      const second = await owner.registerDevice({ accountId, ...deviceProfile() });
      const snapshot = await owner.snapshot();
      const a = await open(first);
      const b = await open(second);
      const c = await open(second);
      const statuses = () => Promise.all([a(), b(), c()]);
      expect(await statuses()).toEqual([200, 200, 200]);
      await owner.removeDevice({ accountId, deviceId: first.deviceId });
      await expectRevoked(async () => {
        const [removed, ...others] = await statuses();
        expect(others).toEqual([200, 200]);
        return removed;
      });
      await owner.disable({ accountId, requestId: "disable" });
      await Promise.all([expectRevoked(b), expectRevoked(c)]);
      expect(await statuses()).toEqual([401, 401, 401]);
      await owner.reconcile({
        accountId,
        requestId: "re-enable",
        state: "active",
        owner: { issuer: "https://accounts.google.com", subject: accountId },
      });
      const later = await open(await owner.registerDevice({ accountId, ...deviceProfile() }));
      expect(await later()).toBe(200);
      await restored.restore("fresh-manager", snapshot);
      manager = implementation.createManagerHandler(recoveredAuth, config.origin);
      await expectRevoked(later);
    } finally {
      clearInterval(timer);
      await flow.close();
      await Promise.all([auth.close(), owner.close(), recoveredAuth.close(), restored.close(), imported.close()]);
    }
  }, 20000);
}
