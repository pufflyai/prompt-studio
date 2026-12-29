import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { billingStatusSchema } from "pst-sync-contracts";
import { createAuthorityFixture, deviceProfile } from "./authority.fixture";
import * as implementation from "./index";
import { createAuthenticationFixture } from "./manager-authentication.fixture";
import { subscriptions } from "./schema";
import { pretendStripe } from "./stripe.fixture";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const open = (withBilling = true) => {
  const stripe = pretendStripe();
  // Each test is its own service, because the tests share one database.
  const origin = `https://${crypto.randomUUID()}.fixture.test`;
  const authentication = createAuthenticationFixture(fixture.databaseUrl, {
    origin,
    ...(withBilling && { billing: stripe.config }),
  });
  const { auth, connection } = authentication;
  const handle = implementation.createManagerHandler(auth, origin);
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
    auth,
    person,
    notify,
    connection,
    /** Subscribes like a person in the browser, then the provider tells the service. */
    subscribe: async ({ app }: Person) => {
      const { status, body } = await app("POST", "/v1/billing/checkout");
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
      await Promise.all([auth.close(), connection.close()]);
    },
  };
};

test("paying turns Cloud on for the owner, their teams and everyone in them, and ending it turns it off", async () => {
  const { stripe, person, subscribe, join, notify, close } = open();
  try {
    const alex = await person();
    const morgan = await person();
    const outsider = await person();
    const team = await alex.createTeam();
    await join(alex, team, morgan);
    expect(await Promise.all([alex.hasCloud(), alex.hasCloud(team), morgan.hasCloud()])).toEqual([false, false, false]);
    expect(await alex.status()).toMatchObject({ state: "none", total: 1400 });

    const row = await subscribe(alex);
    expect(stripe.state.customers.get(row.customer)?.metadata.accountId).toBe(alex.accountId);
    expect(row.quantity).toBe(2);
    expect(await Promise.all([alex.hasCloud(), alex.hasCloud(team), morgan.hasCloud(team), morgan.hasCloud()])).toEqual(
      [true, true, true, true],
    );
    expect(await outsider.hasCloud()).toBe(false);
    // A member does not pay, and a team of a member is not part of the subscription.
    expect((await morgan.status()).state).toBe("none");
    expect(await morgan.hasCloud(await morgan.createTeam())).toBe(false);
    for (const path of ["notes/move", `plans/move?accountId=${team}`])
      expect((await alex.app("POST", `/v1/workbenches/${path}`, {})).status).toBe(200);
    expect(await Promise.all([alex.paused(), morgan.paused(team)])).toEqual([undefined, undefined]);

    row.status = "canceled";
    expect(await notify("customer.subscription.deleted", row.customer)).toBe(200);
    expect(await Promise.all([alex.hasCloud(), alex.hasCloud(team), morgan.hasCloud()])).toEqual([false, false, false]);
    expect((await alex.status()).state).toBe("ended");
    // Every device still knows where its projects belong.
    expect(await Promise.all([alex.paused(), alex.paused(team), morgan.paused(team), morgan.paused()])).toEqual([
      ["notes"],
      ["plans"],
      ["plans"],
      undefined,
    ]);

    const again = await subscribe(alex);
    expect(again.customer).toBe(row.customer);
    expect(await alex.hasCloud(team)).toBe(true);
    expect(await alex.paused(team)).toBeUndefined();
    // The end of the first subscription is delivered again.
    expect(await notify("customer.subscription.deleted", row.customer)).toBe(200);
    expect(await alex.hasCloud(team)).toBe(true);
  } finally {
    await close();
  }
});

test("someone in two teams is counted once, and a member can join while the provider is down", async () => {
  const { stripe, auth, person, subscribe, join, connection, close } = open();
  try {
    const alex = await person();
    const morgan = await person();
    const teams = [await alex.createTeam(), await alex.createTeam()];
    const row = await subscribe(alex);
    expect(row.quantity).toBe(1);

    stripe.state.down = true;
    for (const team of teams) await join(alex, team, morgan);
    expect(await morgan.hasCloud()).toBe(true);
    await expect(auth.billing!.sendSeats()).rejects.toThrow();
    expect(row.quantity).toBe(1);

    stripe.state.down = false;
    await auth.billing!.sendSeats();
    expect(row.quantity).toBe(2);
    await auth.billing!.sendSeats();
    expect((await alex.app("POST", `/v1/teams/${teams[0]}/members/${morgan.accountId}/remove`, {})).status).toBe(200);
    await auth.billing!.sendSeats();
    expect(row.quantity).toBe(2);
    expect((await morgan.app("POST", `/v1/teams/${teams[1]}/leave`, {})).status).toBe(200);
    await auth.billing!.sendSeats();
    expect(row.quantity).toBe(1);
    // Leaving is not refunded, so the place can be used again until the next payment.
    await join(alex, teams[0], morgan);
    await auth.billing!.sendSeats();
    const casey = await person();
    await join(alex, teams[0], casey);
    await auth.billing!.sendSeats();
    await alex.app("POST", `/v1/teams/${teams[0]}/members/${casey.accountId}/remove`, {});
    await alex.app("POST", `/v1/teams/${teams[0]}/members/${morgan.accountId}/remove`, {});
    await auth.billing!.sendSeats();
    stripe.state.periodEnd += 30 * 86_400;
    await join(alex, teams[0], morgan);
    await auth.billing!.sendSeats();
    expect(stripe.state.seatChanges).toEqual([
      { quantity: 2, proration: "create_prorations" },
      { quantity: 1, proration: "none" },
      { quantity: 2, proration: "none" },
      { quantity: 3, proration: "create_prorations" },
      { quantity: 1, proration: "none" },
      { quantity: 2, proration: "create_prorations" },
    ]);
    const [saved] = await connection.db.select().from(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    expect(saved.seats).toBe(2);
  } finally {
    await close();
  }
});

test("after a failed payment Cloud stays on for 14 days, and paying again resumes it", async () => {
  const { stripe, person, subscribe, notify, connection, close } = open();
  try {
    const alex = await person();
    const row = await subscribe(alex);
    row.status = "past_due";
    await notify("invoice.payment_failed", row.customer);
    const { state, pausesOn } = await alex.status();
    expect(state).toBe("late");
    expect(Math.round((Date.parse(pausesOn!) - Date.now()) / 86_400_000)).toBe(14);
    expect(await alex.hasCloud()).toBe(true);
    // Another failed attempt gives no extra time.
    await notify("invoice.payment_failed", row.customer);
    expect((await alex.status()).pausesOn).toBe(pausesOn);

    await connection.db
      .update(subscriptions)
      .set({ pausesOn: sql`now() - interval '1 second'` })
      .where(eq(subscriptions.accountId, alex.accountId));
    expect(await alex.hasCloud()).toBe(false);
    // Subscribing again opens the page that repairs the payment, not a second subscription.
    const { body } = await alex.app("POST", "/v1/billing/checkout");
    expect(body.url).toBe(`https://pay.example.test/portal/${row.customer}`);
    expect(stripe.state.sessions).toHaveLength(1);

    row.status = "active";
    await notify("invoice.paid", row.customer);
    expect(await alex.hasCloud()).toBe(true);
    expect((await alex.status()).pausesOn).toBeUndefined();
  } finally {
    await close();
  }
});

test("amounts come from the provider, and a new price does not change what a subscriber pays", async () => {
  const { stripe, person, subscribe, close } = open();
  try {
    const alex = await person();
    const terms = { currency: "eur", interval: "month", taxIncluded: true } as const;
    const lines = [{ kind: "seat" as const, count: 1, amount: 700, total: 700 }];
    expect(await alex.status()).toEqual({ ...terms, state: "none", lines, total: 700 });
    await subscribe(alex);
    expect(await alex.status()).toEqual({
      ...terms,
      state: "active",
      lines,
      total: 700,
      nextPayment: "2030-05-17T00:00:00.000Z",
    });
    stripe.state.amount = 900;
    expect((await alex.status()).total).toBe(700);

    const canceled = await alex.app("POST", "/v1/billing/cancellation", { cancel: true });
    expect(canceled.body).toMatchObject({ state: "active", endsOn: "2030-05-17T00:00:00.000Z" });
    expect(canceled.body.nextPayment).toBeUndefined();
    expect(await alex.hasCloud()).toBe(true);
    expect((await alex.app("POST", "/v1/billing/cancellation", { cancel: false })).body.endsOn).toBeUndefined();
  } finally {
    await close();
  }
});

test("a person cannot start two subscriptions, or manage one that does not exist", async () => {
  const { stripe, person, join, close } = open();
  try {
    const alex = await person();
    for (const [method, path, body] of [
      ["POST", "/v1/billing/portal", {}],
      ["POST", "/v1/billing/cancellation", { cancel: true }],
    ] as const)
      expect(await alex.app(method, path, body)).toEqual({
        status: 409,
        body: { error: "This account has no subscription" },
      });
    const page = async () => (await alex.app("POST", "/v1/billing/checkout")).body.url as string;
    const first = await page();
    // Asking again must not close the page on which someone is paying already.
    expect(await page()).toBe(first);
    expect(stripe.state.customers.size).toBe(1);
    // Another person makes the amount on that page wrong.
    await join(alex, await alex.createTeam(), await person());
    expect(await page()).not.toBe(first);
    expect(stripe.state.sessions.map(({ status, quantity }) => [status, quantity])).toEqual([
      ["expired", 1],
      ["open", 2],
    ]);
    stripe.state.sessions[1]!.status = "expired";
    // Two devices at once end up on the same page.
    const pages = await Promise.all([1, 2, 3].map(() => alex.app("POST", "/v1/billing/checkout")));
    const open = stripe.state.sessions.filter(({ status }) => status === "open");
    expect(open).toHaveLength(1);
    expect(pages.map(({ body }) => body.url)).toContain(open[0]!.url);
    stripe.pay(open[0]);
    // The event has not arrived yet.
    expect((await alex.app("POST", "/v1/billing/checkout")).body).toEqual({
      error: "This account already has a subscription",
    });
    expect(await alex.hasCloud()).toBe(true);
  } finally {
    await close();
  }
});

test("only signed events count, and missed ones are repaired, also after a restore", async () => {
  const { stripe, auth, person, subscribe, notify, connection, close } = open();
  try {
    const alex = await person();
    const row = await subscribe(alex);
    row.status = "canceled";
    expect(await notify("customer.subscription.deleted", row.customer, "whsec_someone_else")).toBe(400);
    expect(await notify("customer.subscription.deleted", "customer_of_another_service")).toBe(200);
    expect(await alex.hasCloud()).toBe(true);
    await auth.billing!.readAll();
    expect(await alex.hasCloud()).toBe(false);

    row.status = "active";
    await connection.db.delete(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    // Before the next full read, a person who pays already cannot buy a second subscription.
    expect((await alex.app("POST", "/v1/billing/checkout")).status).toBe(409);
    expect(stripe.state.customers.size).toBe(1);
    expect(await alex.hasCloud()).toBe(true);
    await connection.db.delete(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    await auth.billing!.readAll();
    expect(await alex.hasCloud()).toBe(true);
    // Another deployment of the service uses the same provider account.
    stripe.state.customers.get(row.customer)!.metadata.service = "https://other.example.test";
    await connection.db.delete(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    await auth.billing!.readAll();
    expect(await alex.hasCloud()).toBe(false);
  } finally {
    await close();
  }
});

test("a restored database does not give an unpaid subscription more time", async () => {
  const { stripe, auth, person, subscribe, connection, close } = open();
  try {
    const alex = await person();
    const row = await subscribe(alex);
    row.status = "past_due";
    stripe.state.periodStart -= 15 * 86_400;
    await connection.db.delete(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    await auth.billing!.readAll();
    expect((await alex.status()).state).toBe("late");
    expect(await alex.hasCloud()).toBe(false);
  } finally {
    await close();
  }
});

test("one customer that cannot be read does not hold up the seats of the others", async () => {
  const { stripe, auth, person, subscribe, join, close } = open();
  try {
    const [broken, alex, morgan] = [await person(), await person(), await person()];
    stripe.state.unreadable.add((await subscribe(broken)).customer);
    const team = await alex.createTeam();
    const row = await subscribe(alex);
    await join(alex, team, morgan);
    expect(await auth.billing!.readAll()).toBe(1);
    await auth.billing!.sendSeats();
    expect(row.quantity).toBe(2);
  } finally {
    await close();
  }
});

test("a service without a provider has no payments, and an unavailable provider is named", async () => {
  const without = open(false);
  const { stripe, person, close } = open();
  try {
    const casey = await without.person();
    expect(await casey.app("GET", "/v1/billing")).toEqual({
      status: 404,
      body: { error: "This service has no payments" },
    });
    const alex = await person();
    stripe.state.down = true;
    expect(await alex.app("GET", "/v1/billing")).toEqual({
      status: 503,
      body: { error: "The payment service is not available. Try again later." },
    });
    stripe.state.down = false;
    expect((await alex.app("GET", "/v1/billing")).status).toBe(200);
  } finally {
    await Promise.all([close(), without.close()]);
  }
});
