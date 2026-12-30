import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createAuthorityFixture } from "./authority.fixture";
import { createBillingFixture } from "./billing.fixture";
import * as implementation from "./index";
import { accountFeatures, subscriptions } from "./schema";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const open = createBillingFixture(fixture);

const inviteLink =
  (owner: { app: (method: string, path: string, body?: unknown) => Promise<{ body: unknown }> }) =>
  async (team: string, input = {}) =>
    (await owner.app("POST", `/v1/teams/${team}/invite-links`, input)) as {
      status: number;
      body: { url: string; usesLeft: number; error?: string };
    };

test("people join while there is a free seat, and someone in two teams uses one", async () => {
  const { person, subscribe, join, close } = open();
  try {
    const [alex, morgan, casey, drew] = [await person(), await person(), await person(), await person()];
    const teams = [await alex.createTeam(), await alex.createTeam()];
    await subscribe(alex, 3);
    const links = inviteLink(alex);
    const { body: link } = await links(teams[0]);
    expect(link.usesLeft).toBe(2);
    const accept = (someone: typeof drew, url = link.url) =>
      someone.app("POST", "/v1/team-invitations/accept", { secret: new URL(url).hash.slice(1) });
    // Two people take the last seat of two teams at the same time.
    await join(alex, teams[0], morgan);
    const other = (await links(teams[1])).body.url;
    const both = await Promise.all([accept(casey), accept(drew, other)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 402]);
    expect(both.find(({ status }) => status === 402)?.body.error).toBe(
      "This team has no free seat. Ask its owner to add one.",
    );
    expect(await alex.status()).toMatchObject({ usedSeats: 3, total: 2100 });
    const [joined, late] = both[0].status === 200 ? [casey, drew] : [drew, casey];

    // Morgan has a seat already, so Alex can still invite them to the other team.
    await join(alex, teams[1], morgan);
    await join(alex, teams[both[0].status === 200 ? 1 : 0], joined);
    expect((await alex.status()).usedSeats).toBe(3);
    const full = await links(teams[0]);
    expect([full.status, full.body.error]).toEqual([402, "Every seat is used. Add a seat to invite more people."]);
    for (const [path, body] of [
      ["invite-codes", {}],
      ["invitations", { email: "sam@example.test" }],
    ] as const)
      expect((await alex.app("POST", `/v1/teams/${teams[0]}/${path}`, body)).status).toBe(402);
    // A link that leaked can still be stopped.
    const reset = await links(teams[0], { reset: true });
    expect([reset.status, reset.body.usesLeft]).toEqual([201, 1]);
    expect((await accept(late, reset.body.url)).status).toBe(402);

    for (const team of teams)
      expect((await alex.app("POST", `/v1/teams/${team}/members/${joined.accountId}/remove`, {})).status).toBe(200);
    expect(await alex.status()).toMatchObject({ usedSeats: 2, total: 2100 });
    await join(alex, teams[0], late);
  } finally {
    await close();
  }
});

test("more seats are paid now, and fewer lower the next payment", async () => {
  const { stripe, person, subscribe, join, connection, close } = open();
  try {
    const alex = await person();
    const [team, row] = [await alex.createTeam(), await subscribe(alex, 2)];
    const buy = (seats: number) => alex.app("POST", "/v1/billing/seats", { seats });
    const quote = async (seats: number) => (await alex.app("GET", `/v1/billing/seats?seats=${seats}`)).body;
    // Half of the month is left.
    expect(await quote(5)).toEqual({ seats: 5, dueNow: 1050, total: 3500 });
    expect((await buy(5)).body).toMatchObject({ status: { total: 3500, usedSeats: 1 } });
    await join(alex, team, await person());
    await join(alex, team, await person());
    expect(await buy(2)).toEqual({ status: 422, body: { error: "Everyone in your teams needs a seat" } });
    expect((await buy(3)).body.status.total).toBe(2100);
    expect((await inviteLink(alex)(team)).status).toBe(402);
    // Five seats are paid until the next payment, so two of the four new ones cost nothing now.
    expect(await quote(5)).toMatchObject({ dueNow: 0 });
    expect(await quote(7)).toMatchObject({ dueNow: 700, total: 4900 });
    await buy(7);
    expect(stripe.state.seatChanges).toEqual([
      { quantity: 5, proration: "always_invoice" },
      { quantity: 3, proration: "none" },
      { quantity: 5, proration: "none" },
      { quantity: 7, proration: "always_invoice" },
    ]);
    stripe.state.periodEnd += 30 * 86_400;
    await buy(4);
    stripe.state.periodEnd += 30 * 86_400;
    expect(await quote(5)).toMatchObject({ dueNow: 350 });

    // The new seats start when the person confirmed the payment.
    stripe.state.asksToConfirm = true;
    expect((await buy(6)).body).toMatchObject({ url: "https://pay.example.test/confirm", status: { total: 2800 } });
    const [saved] = await connection.db.select().from(subscriptions).where(eq(subscriptions.accountId, alex.accountId));
    expect(saved.seats).toBe(4);
    row.status = "past_due";
    expect((await buy(6)).body.error).toBe("Pay the open invoice first");
    for (const seats of [0, 1.5, "many"]) expect((await buy(seats as number)).status).toBe(400);
  } finally {
    await close();
  }
});

test("nobody can join on more seats than the open payment page sells", async () => {
  const { person, join, connection, stripe, close } = open();
  try {
    const [alex, morgan] = [await person(), await person()];
    const team = await alex.createTeam();
    const link = (await inviteLink(alex)(team)).body.url;
    expect((await alex.app("POST", "/v1/billing/checkout", { seats: 1 })).status).toBe(201);
    await alex.status();
    const secret = new URL(link).hash.slice(1);
    expect((await morgan.app("POST", "/v1/team-invitations/accept", { secret })).status).toBe(402);
    expect((await alex.app("POST", "/v1/billing/checkout", { seats: 2 })).status).toBe(201);
    expect((await morgan.app("POST", "/v1/team-invitations/accept", { secret })).status).toBe(200);
    // An operator grant needs no seats.
    await connection.db.insert(accountFeatures).values({ accountId: team, feature: "relay" });
    await join(alex, team, await person());
    expect((await alex.status()).usedSeats).toBe(1);
    expect(stripe.state.sessions).toHaveLength(2);
  } finally {
    await close();
  }
});

test("a new owner needs a seat for everyone in the team", async () => {
  const { stripe, notify, person, subscribe, join, close } = open();
  try {
    const [alex, morgan, casey] = [await person(), await person(), await person()];
    const team = await alex.createTeam();
    await subscribe(alex, 3);
    await join(alex, team, morgan);
    await join(alex, team, casey);
    await subscribe(morgan, 2);
    const offer = await alex.app("POST", `/v1/teams/${team}/ownership`, { recipientUserId: morgan.accountId });
    const accept = () => morgan.app("POST", `/v1/teams/${team}/ownership/${offer.body.id}`, { decision: "accept" });
    expect(await accept()).toEqual({
      status: 402,
      body: { error: "You need a seat for each person in this team before you can own it." },
    });
    expect((await alex.status()).usedSeats).toBe(3);
    await morgan.app("POST", "/v1/billing/seats", { seats: 3 });
    expect((await accept()).status).toBe(200);
    expect([(await alex.status()).usedSeats, (await morgan.status()).usedSeats]).toEqual([1, 3]);
    // The seats that someone set by hand at the provider count too.
    stripe.state.subscriptions[1]!.quantity = 4;
    await notify("customer.subscription.updated", stripe.state.subscriptions[1]!.customer);
    expect((await inviteLink(morgan)(team)).body.usesLeft).toBe(1);
  } finally {
    await close();
  }
});
