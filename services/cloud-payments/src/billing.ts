import { eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { accounts, type ManagerDatabase } from "pst-account-manager/extension";
import type { BillingSeatsQuote, BillingSeatsResult, BillingStatus } from "pst-sync-contracts";
import { BillingRefused, BillingUnavailable, SeatChangeRunning, TooFewSeats } from "./billing-errors";
import type { ProviderSubscription, StripeBilling } from "./billing-stripe";
import { subscriptions } from "./schema";
import { countUsedSeats, finishSeatChange, lowerSeatLimit, startSeatChange } from "./seats";

const alreadyPaid = "This account already has a subscription";
const noSubscription = "This account has no subscription";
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
    const bought = found && found.state !== "ended" ? { seats: found.seats, pageEndsAt: null } : {};
    // During a change, the lower one of the old and the new number is the limit.
    const kept = "seats" in bought && {
      seats: sql`case when ${subscriptions.changingUntil} > now() then ${subscriptions.seats} else ${bought.seats} end`,
    };
    // The period that was not paid decides how much time is left, so a restored database does not start it again.
    // Later failures do not extend it.
    const pauses = found?.state === "late" ? new Date(found.dueSince.getTime() + graceMs) : null;
    return db
      .insert(subscriptions)
      .values({ accountId, ...values, ...bought, readAt, pausesOn: pauses })
      .onConflictDoUpdate({
        target: subscriptions.accountId,
        set: {
          ...values,
          ...bought,
          ...kept,
          readAt,
          pausesOn: pauses && sql`coalesce(${subscriptions.pausesOn}, ${pauses})`,
        },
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
    return row && (await read(accountId, row.customerId));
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
    const found = await readAccount(accountId);
    if (!found || found.state === "ended") throw new BillingRefused(noSubscription);
    return found;
  };

  /** Only a paid subscription can change its seats, and never to fewer than the people who use one. */
  const requireSeats = async (accountId: string, seats: number) => {
    const found = await requireSubscription(accountId);
    if (found.state === "late") throw new BillingRefused("Pay the open invoice first");
    if (seats < (await countUsedSeats(db, accountId))) throw new TooFewSeats();
    return found;
  };

  /** Changes the seats at the provider. After an error, the provider is read again to see what it did. */
  const changeSeats = async (
    accountId: string,
    customerId: string,
    change: () => Promise<{ url?: string; page?: { seats: number; pageEndsAt: Date } }>,
  ) => {
    if (!(await startSeatChange(db, accountId))) throw new SeatChangeRunning();
    try {
      const result = await change();
      await finishSeatChange(db, accountId, result.page);
      return result;
    } catch (error) {
      await finishSeatChange(db, accountId);
      await read(accountId, customerId).catch(() => undefined);
      throw error;
    }
  };

  const status = async (accountId: string): Promise<BillingStatus> => {
    const found = await readAccount(accountId);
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
      const { url } = await changeSeats(accountId, customerId, async () => {
        const found = await read(accountId, customerId);
        if (found?.state === "active") throw new BillingRefused(alreadyPaid);
        if (found?.state === "late") return { url: await provider.portal(customerId, returnUrl) };
        if (!(await lowerSeatLimit(db, accountId, seats))) throw new TooFewSeats();
        const { url, endsAt } = await provider.checkout(customerId, seats, returnUrl);
        // An earlier page can be paid until the new one replaces it.
        if ((await read(accountId, customerId))?.state === "active") throw new BillingRefused(alreadyPaid);
        return { url, page: { seats, pageEndsAt: endsAt } };
      });
      return { url };
    },
    async portal(accountId: string) {
      const row = await stored(accountId);
      if (!row || row.state === "none") throw new BillingRefused(noSubscription);
      return { url: await provider.portal(row.customerId, returnUrl) };
    },
    async quoteSeats(accountId: string, seats: number): Promise<BillingSeatsQuote> {
      const found = await requireSeats(accountId, seats);
      const dueNow = await provider.quoteSeats(found, seats);
      return { seats, dueNow, total: seats * found.price.amount, paidSeats: found.paidSeats };
    },
    async setSeats(accountId: string, seats: number): Promise<BillingSeatsResult> {
      const row = await stored(accountId);
      if (!row) throw new BillingRefused(noSubscription);
      const { url } = await changeSeats(accountId, row.customerId, async () => {
        const found = await requireSeats(accountId, seats);
        if (!(await lowerSeatLimit(db, accountId, seats))) throw new TooFewSeats();
        return { url: await provider.setSeats(found, seats) };
      });
      return { status: await status(accountId), ...(url && { url }) };
    },
    async setCancellation(accountId: string, cancel: boolean) {
      const found = await requireSubscription(accountId);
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
