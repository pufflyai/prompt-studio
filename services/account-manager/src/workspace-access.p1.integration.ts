import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { createLocalJWKSet, jwtVerify } from "jose";
import { createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const workspaceApiBaseUrl = "https://cloud.example.test/workspaces";
const issuePath = (deviceId: string) => `/v1/devices/${deviceId}/workspace-access`;
const checkPath = "/v1/workspace-access/check";

function request(
  handler: Awaited<ReturnType<typeof implementation.createManagerHandler>>,
  path: string,
  token: string,
) {
  return handler(
    new Request(`https://auth.fixture.test${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }),
  );
}

test("issues workspace grants only for the current enrolled device and workspace audience", async () => {
  const owner = fixture.owner();
  const config = authenticationConfig(fixture.databaseUrl);
  const auth = implementation.createManagerAuthentication({ ...config, workspaceApiBaseUrl });
  const handler = implementation.createManagerHandler(auth, config.origin);
  try {
    const accountId = await provisionAccount(owner, false);
    const profile = deviceProfile();
    const device = await owner.registerDevice({ accountId, ...profile });
    const anotherDevice = await owner.registerDevice({ accountId, ...deviceProfile() });
    expect((await request(handler, issuePath(anotherDevice.deviceId), device.token)).status).toBe(401);

    const issued = await request(handler, issuePath(profile.deviceId), device.token);
    expect(issued.status).toBe(200);
    expect(issued.headers.get("cache-control")).toBe("no-store");
    const result = await issued.json();
    expect(result.workspace_api_base_url).toBe(workspaceApiBaseUrl);
    expect(JSON.stringify(result)).not.toContain(device.token);

    const keys = createLocalJWKSet(await auth.jwks());
    const { payload } = await jwtVerify(result.access_token, keys, {
      issuer: config.origin,
      audience: workspaceApiBaseUrl,
    });
    expect(payload).toMatchObject({ sub: accountId, deviceId: profile.deviceId, tokenType: "pstdio-workspace-access" });
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(300);
    expect(Date.parse(result.expires_at)).toBe(payload.exp! * 1000);
    await expect(jwtVerify(result.access_token, keys, { audience: config.audience })).rejects.toThrow();
    expect((await request(handler, checkPath, result.access_token)).status).toBe(200);

    await owner.registerDevice({ accountId, ...profile });
    expect((await request(handler, checkPath, result.access_token)).status).toBe(401);
    expect((await request(handler, issuePath(profile.deviceId), device.token)).status).toBe(401);
  } finally {
    await Promise.all([auth.close(), owner.close()]);
  }
});

test("only permitted workspace operators can page personal accounts, without device credentials", async () => {
  const owner = fixture.owner();
  const config = authenticationConfig(fixture.databaseUrl);
  const accountId = await provisionAccount(owner, false);
  const auth = implementation.createManagerAuthentication({
    ...config,
    workspaceApiBaseUrl,
    directoryAccounts: [accountId],
  });
  const handler = implementation.createManagerHandler(auth, config.origin);
  const grant = async (id: string) => {
    const device = await owner.registerDevice({ accountId: id, ...deviceProfile() });
    const issued = await request(handler, issuePath(device.deviceId), device.token);
    return (await issued.json()).access_token;
  };
  try {
    const path = "/v1/workspace-access/users";
    expect((await request(handler, path, await grant(await provisionAccount(owner, false)))).status).toBe(403);
    const token = await grant(accountId);
    const response = await request(handler, path, token);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { items } = await response.json();
    expect(items.find((row: { id: string }) => row.id === accountId)).toEqual({
      id: accountId,
      state: "active",
      email: null,
      avatarUrl: null,
      provider: "Google",
      createdAt: null,
      lastSeenAt: expect.any(String),
    });
    const sql = new SQL(fixture.databaseUrl);
    try {
      const avatarUrl = "https://lh3.googleusercontent.com/a/sample";
      await sql`insert into auth_users (id, name, email, "emailVerified", image, "createdAt", "updatedAt")
              values (${accountId}, 'Example', 'sample@example.test', true, ${avatarUrl}, now(), now())`;
      await sql`insert into auth_accounts (id, "userId", "accountId", "providerId", "createdAt", "updatedAt")
              values (${accountId}, ${accountId}, ${accountId}, 'google', now(), now())`;
      const readAvatar = async () => {
        const page = await (await request(handler, path, token)).json();
        return page.items.find((row: { id: string }) => row.id === accountId).avatarUrl;
      };
      expect(await readAvatar()).toBe(avatarUrl);
      await sql`update auth_users set image='https://lh3.googleusercontent.com.other.test/a/sample' where id=${accountId}`;
      expect(await readAvatar()).toBeNull();
    } finally {
      await sql.close();
    }
  } finally {
    await Promise.all([auth.close(), owner.close()]);
  }
});
