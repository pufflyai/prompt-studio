import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeAccount } from "./native-account";

test.each([
  true,
  false,
])("explicit Google login enrolls with a compatible device profile (legacy=%s)", async (legacy) => {
  const root = await mkdtemp(join(tmpdir(), "legacy-login-"));
  const origin = "https://manager.fixture.test";
  const original = globalThis.fetch;
  let profile: unknown;
  globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== origin) return original(input, init);
    if (url.pathname === "/v1/sign-in-providers")
      return legacy
        ? new Response(null, { status: 404 })
        : Response.json({ google: true, microsoft: false, github: false });
    if (url.pathname === "/api/auth/one-time-token/verify")
      return Response.json({
        session: { token: "fixture", expiresAt: new Date(Date.now() + 60000) },
        user: { id: "owner", email: "owner@fixture.test", emailVerified: true },
      });
    if (url.pathname === "/v1/device-login") {
      const body = JSON.parse(String(init?.body));
      profile = body;
      if (legacy && "provider" in body) return new Response(null, { status: 400 });
      return Response.json({ accountId: "owner", deviceId: "device", token: "fixture", relayOrigin: origin });
    }
    if (url.pathname === "/v1/account") return Response.json({ features: { relay: false } });
    return Response.json([]);
  }, original);
  const account = createNativeAccount({
    file: join(root, "account.json"),
    environment: { get: async () => ({ environmentId: "device" }) },
    projects: { get: async () => null },
  });
  try {
    const start = new URL((await account.login(origin, "google")).url);
    expect(start.searchParams.get("provider")).toBe("google");
    const callback = new URL(start.searchParams.get("callback")!);
    callback.searchParams.set("state", start.searchParams.get("state")!);
    callback.searchParams.set("code", "fixture");
    expect((await fetch(callback)).status).toBe(200);
    expect(profile).toEqual({
      deviceId: "device",
      platform: expect.any(String),
      name: expect.any(String),
      ...(!legacy && { provider: "google" }),
    });
  } finally {
    await account.close();
    globalThis.fetch = original;
    await rm(root, { recursive: true, force: true });
  }
});
