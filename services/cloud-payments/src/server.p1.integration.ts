import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createBillingFixture, createPaymentsDatabase } from "./billing.fixture";

const fixture = createPaymentsDatabase();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const run = (script: string, args: string[], env: Record<string, string> = {}) =>
  Bun.spawn([process.execPath, resolve(import.meta.dir, script), ...args], {
    env: { PATH: process.env.PATH, DATABASE_URL: fixture.databaseUrl, ...env },
    stdout: "pipe",
    stderr: "inherit",
  });

const readAddress = async (output: ReadableStream<Uint8Array>) => {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of output) {
    text += decoder.decode(chunk, { stream: true });
    const address = text.match(/listening on (\S+)\n/)?.[1];
    if (address) return address;
  }
  throw new Error("The service did not start");
};

test("the service starts with payments, gives Cloud to people who pay and stops", async () => {
  const { person, subscribe, close } = createBillingFixture(fixture)();
  const [paying, free] = [await person(), await person()];
  await subscribe(paying);
  await close();
  const child = run("server.ts", [], {
    MANAGER_ORIGIN: "https://auth.fixture.test/",
    MANAGER_PORT: "0",
    RELAY_AUDIENCE: "https://relay.fixture.test",
    BETTER_AUTH_SECRET: "disposable-library-secret-fixture-only-0123456789",
    GOOGLE_CLIENT_ID: "fixture-google-client",
    GOOGLE_CLIENT_SECRET: "fixture-google-secret",
    SESSION_LIFETIME_SECONDS: "120",
    SESSION_UPDATE_AGE_SECONDS: "60",
    ACCESS_LIFETIME_SECONDS: "30",
    // The first sync must not reach the real provider.
    HTTPS_PROXY: "http://127.0.0.1:1",
    BILLING_SECRET: "sk_test_fixture",
    BILLING_EVENT_SECRET: "whsec_fixture",
    BILLING_SEAT_PRICE_ID: "price_fixture",
  });
  try {
    const address = await readAddress(child.stdout);
    const status = async (path: string) => (await fetch(address + path)).status;
    expect(await Promise.all(["/health", "/v1/billing", "/v1/billing/return"].map(status))).toEqual([200, 401, 200]);
    const features = async ({ accountId, token }: typeof paying) => {
      const headers = { authorization: `Bearer ${token}` };
      return (await (await fetch(`${address}/v1/account?accountId=${accountId}`, { headers })).json()).features;
    };
    expect(await features(paying)).toEqual({ relay: true });
    expect(await features(free)).toEqual({ relay: false });
  } finally {
    child.kill("SIGTERM");
  }
  expect(await child.exited).toBe(0);
}, 30_000);

test("the operator report shows Cloud that a subscription pays for", async () => {
  const { person, subscribe, close } = createBillingFixture(fixture)();
  try {
    const alex = await person();
    const report = async () => {
      const child = run("../scripts/account-inspection.ts", ["--account", alex.accountId]);
      return JSON.parse(await new Response(child.stdout).text()).features;
    };
    expect(await report()).toEqual({ relay: false });
    await subscribe(alex);
    expect(await report()).toEqual({ relay: true });
  } finally {
    await close();
  }
}, 30_000);
