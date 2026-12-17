import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";
import { createWorkspaceGateway } from "./workspaces/gateway";
import { revokePendingPreviews, startPreviewRevocations } from "./workspaces/preview-revocation";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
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

// PocketCoder binds each invitation and subsequent cookie to the issuing machine key.
function controllerFixture() {
  const tokens = new Map<string, string>();
  const invitations = new Map<string, string>();
  const cookies = new Map<string, string>();
  const revoked = new Set<string>();
  let unavailable = false;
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
  const transport = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    return new URL(request.url).origin === config.origin ? manager(request) : upstream.handle(request);
  }) as typeof fetch;
  const service = { controller, previewServiceToken, managerOrigin: config.origin };
  const gateway = createWorkspaceGateway(
    { ...service, allowLaunch: false, preview: { api: new URL(config.origin), views } },
    transport,
  );
  async function open(device: { deviceId: string; token: string }) {
    const { access_token } = await auth.workspaceAccess!.issue(device.token, device.deviceId);
    const result = await gateway(
      new Request(`https://workspaces.example.test/v1/workspaces/${workspaceId}/previews/web`, {
        method: "POST",
        headers: { authorization: `Bearer ${access_token}` },
      }),
    );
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
    await owner.removeDevice({ accountId, deviceId: first.deviceId });
    await owner.registerDevice({ accountId, ...deviceProfile(first.deviceId) });
    upstream.setUnavailable(true);
    await expect(revokePendingPreviews(service, transport)).rejects.toThrow("pending");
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
