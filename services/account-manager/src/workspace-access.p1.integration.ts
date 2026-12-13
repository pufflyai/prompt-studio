import { afterAll, beforeAll, expect, test } from "bun:test";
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
