import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { BillingStatus } from "pst-sync-contracts";
import { BillingUnavailable, type ProviderSubscription, type StripeBilling } from "./billing-stripe";
import type { ManagerDatabase } from "./database";
import { accounts, subscriptions, teamMembers } from "./schema";

/** The request makes no sense for the subscription as it is now. */
export class BillingRefused extends Error {}

const alreadyPaid = "This account already has a subscription";
const graceMs = 14 * 86_400_000;

/** Everyone in the teams that a person owns, and that person. Each one counts once. */
const countPeople = async (db: Pick<ManagerDatabase, "select">, accountId: string) => {
  const owned = db
    .select({ id: teamMembers.accountId })
    .from(teamMembers)
    .innerJoin(accounts, eq(accounts.id, teamMembers.accountId))
    .where(and(eq(teamMembers.userId, accountId), eq(teamMembers.role, "owner"), eq(accounts.state, "active")));
  const [row] = await db
    .select({ people: sql<number>`count(distinct ${teamMembers.userId})::int` })
    .from(teamMembers)
    .where(inArray(teamMembers.accountId, owned));
  return Math.max(row.people, 1);
};

type ReadProfile = (db: Pick<ManagerDatabase, "select">, accountId: string) => Promise<{ email: string } | undefined>;

export const createBilling = (
  db: ManagerDatabase,
  provider: StripeBilling,
  readProfile: ReadProfile,
  returnUrl: string,
) => {
  const stored = async (accountId: string) => {
    const [row] = await db.select().from(subscriptions).where(eq(subscriptions.accountId, accountId));
    return row;
  };

  const save = (accountId: string, customerId: string, found: ProviderSubscription | undefined, readAt: Date) => {
    const state: BillingStatus["state"] = found?.state ?? "none";
    const values = { customerId, subscriptionId: found?.subscriptionId ?? null, state, seats: found?.seats ?? 0 };
    // The period that was not paid decides how much time is left, so a restored database does not start it again.
    // Later failures do not extend it.
    const pauses = found?.state === "late" ? new Date(found.dueSince.getTime() + graceMs) : null;
    return db
      .insert(subscriptions)
      .values({ accountId, ...values, readAt, pausesOn: pauses })
      .onConflictDoUpdate({
        target: subscriptions.accountId,
        set: { ...values, readAt, pausesOn: pauses && sql`coalesce(${subscriptions.pausesOn}, ${pauses})` },
        setWhere: or(isNull(subscriptions.readAt), lte(subscriptions.readAt, readAt)),
      });
  };

  /** Events can arrive late, twice or out of order, so none of them is trusted for more than whom to read. */
  const read = async (accountId: string, customerId: string) => {
    const readAt = new Date();
    const found = await provider.subscription(customerId);
    await save(accountId, customerId, found, readAt);
    return found;
  };

  const readAccount = async (accountId: string) => {
    const row = await stored(accountId);
    return { row, found: row && (await read(accountId, row.customerId)) };
  };

  const customer = async (accountId: string) => {
    const known = await stored(accountId);
    if (known) return known.customerId;
    const customerId =
      (await provider.findCustomer(accountId)) ??
      (await provider.createCustomer(accountId, (await readProfile(db, accountId))?.email));
    await db
      .insert(subscriptions)
      .values({ accountId, customerId })
      .onConflictDoNothing({ target: subscriptions.accountId });
    return (await stored(accountId)).customerId;
  };

  const requireSubscription = async (accountId: string) => {
    const { row, found } = await readAccount(accountId);
    if (!row || !found || found.state === "ended") throw new BillingRefused("This account has no subscription");
    return { customerId: row.customerId, found };
  };

  const updateSeats = async (accountId: string, customerId: string) => {
    const found = await provider.subscription(customerId);
    if (found && found.state !== "ended") {
      const people = await countPeople(db, accountId);
      if (people !== found.seats) await provider.setSeats(found, people);
    }
    await read(accountId, customerId);
  };

  const status = async (accountId: string): Promise<BillingStatus> => {
    const { found } = await readAccount(accountId);
    const paying = found !== undefined && found.state !== "ended";
    const { productId: _productId, amount, ...terms } = paying ? found.price : await provider.seatPrice();
    const count = paying ? found.seats : await countPeople(db, accountId);
    const total = count * amount;
    const pausesOn = found?.state === "late" ? (await stored(accountId)).pausesOn : null;
    return {
      ...terms,
      state: found?.state ?? "none",
      lines: [{ kind: "seat", count, amount, total }],
      total,
      ...(paying && (found.endsOn ? { endsOn: found.endsOn.toISOString() } : {})),
      ...(paying && !found.endsOn && { nextPayment: found.paidUntil.toISOString() }),
      ...(pausesOn && { pausesOn: pausesOn.toISOString() }),
    };
  };

  return {
    status,
    /** Opens the payment page. A subscription with a failed payment is repaired instead of bought again. */
    async checkout(accountId: string) {
      const customerId = await customer(accountId);
      const found = await read(accountId, customerId);
      if (found?.state === "active") throw new BillingRefused(alreadyPaid);
      if (found?.state === "late") return { url: await provider.portal(customerId, returnUrl) };
      const url = await provider.checkout(customerId, await countPeople(db, accountId), returnUrl);
      // An earlier page can be paid until the new one replaces it.
      if ((await read(accountId, customerId))?.state === "active") throw new BillingRefused(alreadyPaid);
      return { url };
    },
    async portal(accountId: string) {
      const row = await stored(accountId);
      if (!row || row.state === "none") throw new BillingRefused("This account has no subscription");
      return { url: await provider.portal(row.customerId, returnUrl) };
    },
    async setCancellation(accountId: string, cancel: boolean) {
      const { found } = await requireSubscription(accountId);
      await provider.setCancellation(found.subscriptionId, cancel);
      return status(accountId);
    },
    async receiveEvent(payload: string, signature: string) {
      const customerId = await provider.readEvent(payload, signature);
      if (!customerId) return;
      const [row] = await db.select().from(subscriptions).where(eq(subscriptions.customerId, customerId));
      // Another deployment can share the provider account. After a restore, `readAll` finds the customer.
      if (row) await read(row.accountId, customerId);
    },
    /** Tells the provider how many people there are now. Joining and leaving never wait for it. */
    async sendSeats() {
      const paying = await db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.state, ["active", "late"]));
      let failure: unknown;
      for (const { accountId, customerId, seats } of paying) {
        if ((await countPeople(db, accountId)) === seats) continue;
        // One customer that cannot be updated must not hold up the others.
        await updateSeats(accountId, customerId).catch((error) => {
          failure = error;
        });
      }
      if (failure) throw failure;
    },
    /**
     * Repairs missed events, and finds subscriptions again after the database was restored without them. It fails only
     * if the provider cannot list its customers. Otherwise it returns how many of them could not be read.
     */
    async readAll() {
      const customers = await provider.customers();
      const known = await db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.state, ["active", "late"]));
      for (const { customerId, accountId } of known) customers.set(customerId, accountId);
      let unread = 0;
      for (const [customerId, accountId] of customers) {
        const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
        if (!account) continue;
        await read(accountId, customerId).catch(() => {
          unread += 1;
        });
      }
      return unread;
    },
  };
};
export type Billing = ReturnType<typeof createBilling>;

const minuteMs = 60_000;
const minutesPerFullRead = 60;

/** Keeps the provider and this service equal in the background. */
export const startBillingSync = (
  billing: Pick<Billing, "readAll" | "sendSeats">,
  failed: () => void,
  everyMs = minuteMs,
) => {
  let minutesLeft = 0;
  let running = Promise.resolve();
  let busy = false;
  const tick = async () => {
    minutesLeft -= 1;
    try {
      if (minutesLeft < 0) {
        // Without the list of customers, this is tried again after a minute. One customer that cannot be read waits for
        // the next full read, so it does not hold up the others.
        const unread = await billing.readAll();
        minutesLeft = minutesPerFullRead - 1;
        if (unread > 0) failed();
      }
      await billing.sendSeats();
    } catch (error) {
      failed();
      if (!(error instanceof BillingUnavailable)) console.error(JSON.stringify({ event: "billing.sync.failed" }));
    }
  };
  const run = () => {
    if (busy) return;
    busy = true;
    running = tick().finally(() => {
      busy = false;
    });
  };
  run();
  const timer = setInterval(run, everyMs);
  return async () => {
    clearInterval(timer);
    await running;
  };
};
