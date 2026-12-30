import { expect } from "bun:test";
import { resolve } from "node:path";
import * as manager from "pst-account-manager";
import { addCloudRules } from "pst-account-manager/extension";
import { createAuthenticationFixture, createAuthorityFixture, deviceProfile } from "pst-account-manager/testing";
import { billingStatusSchema } from "pst-sync-contracts";
import { migrateAccountManager } from "./index";
import { createPayments } from "./payments";
import { pretendStripe } from "./stripe.fixture";

/** A database with the tables of the manager and of payments. */
export const createPaymentsDatabase = () => {
  const paymentsFolder = resolve(import.meta.dir, "../drizzle");
  return createAuthorityFixture({
    ...manager,
    migrateAccountManager: (databaseUrl, folder) => migrateAccountManager(databaseUrl, folder, paymentsFolder),
  });
};

/** Each call opens its own service with its own pretend payment provider. */
export const createBillingFixture = (fixture: { databaseUrl: string }) => () => {
  const stripe = pretendStripe();
  // Each test is its own service, because the tests share one database.
  const origin = `https://${crypto.randomUUID()}.fixture.test`;
  const authentication = createAuthenticationFixture(fixture.databaseUrl, { origin });
  const { auth, connection } = authentication;
  const payments = createPayments({ billing: stripe.config, databaseUrl: fixture.databaseUrl }, auth);
  addCloudRules(payments.rules);
  const handle = manager.createManagerHandler(auth, origin, undefined, undefined, payments.http);
  const send = async (method: string, path: string, headers: Record<string, string>, body?: string) => {
    const response = await handle(new Request(origin + path, { method, headers, body }));
    return { status: response.status, body: await response.json() };
  };
  const person = async () => {
    const login = await authentication.login(crypto.randomUUID());
    const { accountId, token } = await auth.loginDevice(login.headers, deviceProfile());
    const app = (method: string, path: string, body?: unknown) =>
      send(method, path, { authorization: `Bearer ${token}` }, body === undefined ? undefined : JSON.stringify(body));
    return {
      accountId,
      token,
      app,
      hasCloud: async (account = accountId) =>
        (await app("GET", `/v1/account?accountId=${account}`)).body.features.relay as boolean,
      paused: async (account = accountId) =>
        (await app("GET", `/v1/account?accountId=${account}`)).body.pausedProjects as string[] | undefined,
      status: async () => {
        const { status, body } = await app("GET", "/v1/billing");
        expect(status).toBe(200);
        return billingStatusSchema.parse(body);
      },
      createTeam: async () =>
        (await app("POST", "/v1/teams", { name: "Studio", membersOpenAllProjects: true })).body.accountId as string,
    };
  };
  type Person = Awaited<ReturnType<typeof person>>;
  const notify = async (type: string, customer: string, secret?: string) => {
    const { body, signature } = await stripe.event(type, customer, secret);
    return (await send("POST", "/v1/billing/events", { "stripe-signature": signature }, body)).status;
  };
  return {
    stripe,
    billing: payments.billing,
    person,
    notify,
    connection,
    /** Subscribes like a person in the browser, then the provider tells the service. */
    subscribe: async ({ app }: Person, seats = 1) => {
      const { status, body } = await app("POST", "/v1/billing/checkout", { seats });
      expect(status).toBe(201);
      expect(body.url).toStartWith("https://pay.example.test/session");
      const row = stripe.pay();
      expect(await notify("checkout.session.completed", row.customer)).toBe(200);
      return row;
    },
    join: async (owner: Person, team: string, member: Person) => {
      const { url } = (await owner.app("POST", `/v1/teams/${team}/invite-links`, {})).body;
      const joined = await member.app("POST", "/v1/team-invitations/accept", { secret: new URL(url).hash.slice(1) });
      expect(joined.status).toBe(200);
    },
    close: async () => {
      stripe.close();
      await Promise.all([payments.close(), auth.close(), connection.close()]);
    },
  };
};
