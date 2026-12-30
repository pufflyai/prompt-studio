import { eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { BillingSeatsQuote, BillingSeatsResult, BillingStatus } from "pst-sync-contracts";
import { BillingUnavailable, type ProviderSubscription, type StripeBilling } from "./billing-stripe";
import type { ManagerDatabase } from "./database";
import { accounts, subscriptions } from "./schema";
import { countUsedSeats, limitSeats } from "./seats";

/** The request makes no sense for the subscription as it is now. */
export class BillingRefused extends Error {
  readonly status: number = 409;
}

/** More people use a seat than the number that was asked for. */
class TooFewSeats extends BillingRefused {
  override readonly status = 422;
  constructor() {
    super("Everyone in your teams needs a seat");
  }
}

const alreadyPaid = "This account already has a subscription";
const graceMs = 14 * 86_400_000;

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
    const values = { customerId, subscriptionId: found?.subscriptionId ?? null, state };
    // Without a subscription that runs, the number of the open payment page stays.
    const seats = found && found.state !== "ended" ? { seats: found.seats } : {};
    // The period that was not paid decides how much time is left, so a restored database does not start it again.
    // Later failures do not extend it.
    const pauses = found?.state === "late" ? new Date(found.dueSince.getTime() + graceMs) : null;
    return db
      .insert(subscriptions)
      .values({ accountId, ...values, ...seats, readAt, pausesOn: pauses })
      .onConflictDoUpdate({
        target: subscriptions.accountId,
        set: { ...values, ...seats, readAt, pausesOn: pauses && sql`coalesce(${subscriptions.pausesOn}, ${pauses})` },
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

  /** Only a paid subscription can change its seats, and never to fewer than the people who use one. */
  const requireSeats = async (accountId: string, seats: number) => {
    const { customerId, found } = await requireSubscription(accountId);
    if (found.state === "late") throw new BillingRefused("Pay the open invoice first");
    if (seats < (await countUsedSeats(db, accountId))) throw new TooFewSeats();
    return { customerId, found };
  };

  const status = async (accountId: string): Promise<BillingStatus> => {
    const { found } = await readAccount(accountId);
    const paying = found !== undefined && found.state !== "ended";
    const { productId: _productId, amount, ...terms } = paying ? found.price : await provider.seatPrice();
    const usedSeats = await countUsedSeats(db, accountId);
    const count = paying ? found.seats : usedSeats;
    const total = count * amount;
    const pausesOn = found?.state === "late" ? (await stored(accountId)).pausesOn : null;
    return {
      ...terms,
      state: found?.state ?? "none",
      lines: [{ kind: "seat", count, amount, total }],
      total,
      usedSeats,
      ...(paying && (found.endsOn ? { endsOn: found.endsOn.toISOString() } : {})),
      ...(paying && !found.endsOn && { nextPayment: found.paidUntil.toISOString() }),
      ...(pausesOn && { pausesOn: pausesOn.toISOString() }),
    };
  };

  return {
    status,
    /** Opens the payment page. A subscription with a failed payment is repaired instead of bought again. */
    async checkout(accountId: string, seats: number) {
      const customerId = await customer(accountId);
      const found = await read(accountId, customerId);
      if (found?.state === "active") throw new BillingRefused(alreadyPaid);
      if (found?.state === "late") return { url: await provider.portal(customerId, returnUrl) };
      // Nobody can join on more seats than this page sells while it is open.
      if (!(await limitSeats(db, accountId, seats))) throw new TooFewSeats();
      const url = await provider.checkout(customerId, seats, returnUrl);
      // An earlier page can be paid until the new one replaces it.
      if ((await read(accountId, customerId))?.state === "active") throw new BillingRefused(alreadyPaid);
      return { url };
    },
    async portal(accountId: string) {
      const row = await stored(accountId);
      if (!row || row.state === "none") throw new BillingRefused("This account has no subscription");
      return { url: await provider.portal(row.customerId, returnUrl) };
    },
    async quoteSeats(accountId: string, seats: number): Promise<BillingSeatsQuote> {
      const { found } = await requireSeats(accountId, seats);
      return { seats, dueNow: await provider.quoteSeats(found, seats), total: seats * found.price.amount };
    },
    async setSeats(accountId: string, seats: number): Promise<BillingSeatsResult> {
      const { customerId, found } = await requireSeats(accountId, seats);
      // Fewer seats count at once, so that nobody takes one that is going away.
      if (seats < found.seats && !(await limitSeats(db, accountId, seats))) throw new TooFewSeats();
      const url = await provider.setSeats(found, seats).catch(async (error) => {
        await read(accountId, customerId).catch(() => undefined);
        throw error;
      });
      return { status: await status(accountId), ...(url && { url }) };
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

/** Repairs in the background what missed events left wrong. */
export const startBillingSync = (billing: Pick<Billing, "readAll">, failed: () => void, everyMs = minuteMs) => {
  let minutesLeft = 0;
  let running = Promise.resolve();
  let busy = false;
  const tick = async () => {
    minutesLeft -= 1;
    if (minutesLeft >= 0) return;
    try {
      // Without the list of customers, this is tried again after a minute. One customer that cannot be read waits for
      // the next full read, so it does not hold up the others.
      const unread = await billing.readAll();
      minutesLeft = minutesPerFullRead - 1;
      if (unread > 0) failed();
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
