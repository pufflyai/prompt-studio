import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createAuthorityFixture, deviceProfile } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig, createAuthenticationFixture } from "./manager-authentication.fixture";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const createDevice = async () => {
  const authentication = createAuthenticationFixture(fixture.databaseUrl);
  try {
    const { headers } = await authentication.login(crypto.randomUUID());
    return await authentication.auth.loginDevice(headers, deviceProfile());
  } finally {
    await Promise.all([authentication.auth.close(), authentication.connection.close()]);
  }
};

const start = async (script: string, env: Record<string, string> = {}) => {
  const config = authenticationConfig(fixture.databaseUrl);
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, script)], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: config.databaseUrl,
      MANAGER_ORIGIN: `${config.origin}/`,
      MANAGER_PORT: "0",
      RELAY_AUDIENCE: config.audience,
      BETTER_AUTH_SECRET: config.secret,
      GOOGLE_CLIENT_ID: config.googleClientId,
      GOOGLE_CLIENT_SECRET: config.googleClientSecret,
      SESSION_LIFETIME_SECONDS: String(config.sessionLifetimeSeconds),
      SESSION_UPDATE_AGE_SECONDS: String(config.sessionUpdateAgeSeconds),
      ACCESS_LIFETIME_SECONDS: String(config.accessLifetimeSeconds),
      ...env,
    },
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let output = "";
  const read = async () => {
    const { done, value } = await reader.read();
    output += decoder.decode(value, { stream: !done });
    return !done;
  };
  while (!output.includes("\n") && (await read()));
  const address = output.match(/listening on (\S+)\n/)?.[1];
  if (!address) throw new Error("The manager did not start");
  return {
    request: async (path: string, token?: string, body?: unknown) => {
      const response = await fetch(address + path, {
        method: body === undefined ? "GET" : "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    },
    stop: async () => {
      child.kill("SIGTERM");
      while (await read());
      expect(await child.exited).toBe(0);
      return output;
    },
  };
};

test("a deployment adds its own rules and requests to the running manager", async () => {
  const [chosen, other] = [await createDevice(), await createDevice()];
  const manager = await start("start-manager.fixture.ts", { FIXTURE_ACCOUNT: chosen.accountId });
  expect((await manager.request("/health")).status).toBe(200);
  expect((await manager.request("/v1/own")).body).toEqual({ origin: "https://auth.fixture.test" });
  const account = async ({ token }: typeof chosen) => (await manager.request("/v1/account", token)).body.features;
  expect(await account(chosen)).toEqual({ relay: true });
  expect(await account(other)).toEqual({ relay: false });
  const team = (await manager.request("/v1/teams", chosen.token, { name: "Studio" })).body.accountId;
  expect(await manager.request(`/v1/teams/${team}/invite-links`, chosen.token, {})).toEqual({
    status: 402,
    body: { error: "This team is full" },
  });
  expect(await manager.stop()).toContain("own work stopped");
}, 30_000);

test("without additions, a team has no limit and the manager answers only its own requests", async () => {
  const device = await createDevice();
  const manager = await start("server.ts");
  expect((await manager.request("/v1/own")).status).toBe(404);
  expect((await manager.request("/v1/account", device.token)).body.features).toEqual({ relay: false });
  const team = (await manager.request("/v1/teams", device.token, { name: "Studio" })).body.accountId;
  expect((await manager.request(`/v1/teams/${team}/invite-links`, device.token, {})).status).toBe(201);
  await manager.stop();
}, 30_000);
