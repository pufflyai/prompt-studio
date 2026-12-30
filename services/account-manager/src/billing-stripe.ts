import { type BillingStatus, billingStatusSchema } from "pst-sync-contracts";
import Stripe from "stripe";
import { z } from "zod";
import { BillingUnavailable, InvalidBillingEvent, PaymentNotCompleted } from "./billing-errors";

export const billingConfigSchema = z.strictObject({
  secret: z.string().min(1),
  eventSecret: z.string().min(1),
  seatPriceId: z.string().min(1),
  /** Replaces the provider's address in tests. */
  address: z.url().optional(),
});
export type BillingConfig = z.infer<typeof billingConfigSchema>;

export const billingConfigFromEnvironment = (env: Record<string, string | undefined>): BillingConfig | undefined => {
  if (!env.BILLING_PROVIDER) return undefined;
  if (env.BILLING_PROVIDER !== "stripe") throw new Error("BILLING_PROVIDER must be stripe");
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`BILLING_PROVIDER requires ${name}`);
    return value;
  };
  const secret = required("BILLING_SECRET");
  // Payments stay in test mode until Teams launches.
  if (!/^(sk|rk)_test_/.test(secret)) throw new Error("BILLING_SECRET must be a test mode key");
  // Everyone has Cloud there already, so a subscription would charge people for nothing.
  if (env.CLOUD_ACCESS === "everyone") throw new Error("BILLING_PROVIDER cannot be used with CLOUD_ACCESS=everyone");
  return { secret, eventSecret: required("BILLING_EVENT_SECRET"), seatPriceId: required("BILLING_SEAT_PRICE_ID") };
};

const intervalSchema = billingStatusSchema.shape.interval;
const pricesLifetimeMs = 5 * 60_000;
const live = new Set(["active", "trialing", "past_due", "unpaid"]);
const customerOf = (value: string | { id: string } | null) => (typeof value === "string" ? value : value?.id);
const date = (seconds: number) => new Date(seconds * 1000);

interface SeatPrice extends Pick<BillingStatus, "currency" | "interval" | "taxIncluded"> {
  amount: number;
  productId: string;
}

const seatPriceFrom = (price: Stripe.Price): SeatPrice => {
  const interval = intervalSchema.safeParse(price.recurring?.interval);
  if (price.unit_amount === null || !interval.success)
    throw new BillingUnavailable("The seat price must be a fixed monthly or yearly price");
  // The provider would decide by the currency, and the app could then say something else than the payment page.
  if (price.tax_behavior !== "inclusive" && price.tax_behavior !== "exclusive")
    throw new BillingUnavailable("The seat price must say whether it includes tax");
  return {
    currency: price.currency,
    interval: interval.data,
    taxIncluded: price.tax_behavior === "inclusive",
    amount: price.unit_amount,
    productId: customerOf(price.product)!,
  };
};

const paymentState = (status: Stripe.Subscription.Status) => {
  if (status === "active" || status === "trialing") return "active" as const;
  return status === "past_due" || status === "unpaid" ? ("late" as const) : ("ended" as const);
};

/** The most people that this month was paid for. The provider keeps it, so it survives a restore of this service. */
const paidSeats = ({ quantity = 0, metadata, current_period_end: periodEnd }: Stripe.SubscriptionItem) =>
  metadata.paidUntil === String(periodEnd) ? Math.max(quantity, Number(metadata.paidSeats)) : quantity;

const describe = (subscription: Stripe.Subscription, productId: string) => {
  // A new price belongs to the same product, so people who pay an earlier price are found too.
  const item = subscription.items.data.find(({ price }) => customerOf(price.product) === productId);
  if (!item) throw new BillingUnavailable("The subscription has no seats");
  const ends = subscription.cancel_at ?? (subscription.cancel_at_period_end ? item.current_period_end : null);
  return {
    subscriptionId: subscription.id,
    state: paymentState(subscription.status),
    seatItemId: item.id,
    seats: item.quantity ?? 0,
    paidSeats: paidSeats(item),
    price: seatPriceFrom(item.price),
    paidUntil: date(item.current_period_end),
    /** The provider asks for the payment of a period when it starts. */
    dueSince: date(item.current_period_start),
    ...(ends !== null && { endsOn: date(ends) }),
  };
};
export type ProviderSubscription = ReturnType<typeof describe>;

const isProration = ({ parent }: Stripe.InvoiceLineItem) =>
  Boolean(parent?.subscription_item_details?.proration ?? parent?.invoice_item_details?.proration);
const lineWithTax = ({ amount, taxes }: Stripe.InvoiceLineItem) =>
  (taxes ?? []).reduce((sum, tax) => (tax.tax_behavior === "exclusive" ? sum + tax.amount : sum), amount);

const providerErrors = async <T>(action: () => Promise<T>) => {
  try {
    return await action();
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) throw new BillingUnavailable(error.code ?? error.type);
    throw error;
  }
};

const createClient = ({ secret, address }: BillingConfig) => {
  const url = address ? new URL(address) : undefined;
  return new Stripe(secret, {
    maxNetworkRetries: 1,
    timeout: 10_000,
    telemetry: false,
    ...(url && { host: url.hostname, port: url.port, protocol: url.protocol === "http:" ? "http" : "https" }),
  });
};

/** Every call to the payment provider. `service` keeps deployments apart that share one provider account. */
export const createStripeBilling = (config: BillingConfig, service: string) => {
  const stripe = createClient(config);
  let prices: { readAt: number; value: Promise<SeatPrice> } | undefined;

  const seatPrice = () => {
    if (prices && Date.now() - prices.readAt < pricesLifetimeMs) return prices.value;
    const value = providerErrors(async () => seatPriceFrom(await stripe.prices.retrieve(config.seatPriceId)));
    const read = { readAt: Date.now(), value };
    prices = read;
    // A failed read is tried again with the next request.
    value.catch(() => {
      if (prices === read) prices = undefined;
    });
    return value;
  };

  return {
    seatPrice,
    createCustomer: (accountId: string, email?: string) =>
      providerErrors(async () => {
        const customer = await stripe.customers.create(
          { email, metadata: { accountId, service } },
          { idempotencyKey: `customer:${service}:${accountId}:${email ?? ""}` },
        );
        return customer.id;
      }),
    /** Finds the customer again after the database was restored without them. */
    findCustomer: (accountId: string) =>
      providerErrors(async () => {
        const query = Object.entries({ accountId, service })
          .map(([key, value]) => `metadata["${key}"]:${JSON.stringify(value)}`)
          .join(" AND ");
        return (await stripe.customers.search({ query, limit: 1 })).data[0]?.id;
      }),
    /** The live subscription of a customer, or else the last one. */
    subscription: (customerId: string) =>
      providerErrors(async () => {
        const { data } = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
        const newest = data
          .filter(({ status }) => status !== "incomplete" && status !== "incomplete_expired")
          .sort((left, right) => right.created - left.created);
        const current = newest.find(({ status }) => live.has(status)) ?? newest[0];
        return current && describe(current, (await seatPrice()).productId);
      }),
    checkout: (customerId: string, seats: number, returnUrl: string) =>
      providerErrors(async () => {
        const openPages = async () =>
          (await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 })).data.sort(
            (left, right) => right.created - left.created || right.id.localeCompare(left.id),
          );
        // Someone can be paying on the open page already, so it stays as long as it asks for the right amount.
        const metadata = { price: config.seatPriceId, seats: String(seats) };
        const [current] = await openPages();
        if (current?.url && current.metadata?.price === metadata.price && current.metadata.seats === metadata.seats)
          return { url: current.url, endsAt: date(current.expires_at) };
        await stripe.checkout.sessions.create({
          mode: "subscription",
          metadata,
          customer: customerId,
          customer_update: { address: "auto", name: "auto" },
          automatic_tax: { enabled: true },
          // The app shows the price in its own currency, so the page must not convert it.
          adaptive_pricing: { enabled: false },
          tax_id_collection: { enabled: true },
          line_items: [{ price: config.seatPriceId, quantity: seats }],
          success_url: `${returnUrl}?result=paid`,
          cancel_url: `${returnUrl}?result=canceled`,
        });
        // Paying on two pages would start two subscriptions. Two devices that ask at once keep the same page.
        const [newest, ...others] = await openPages();
        for (const { id } of others)
          await stripe.checkout.sessions.expire(id).catch((error) => {
            // The other device closed this page first, or the person just paid on it. The caller reads that next.
            if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
          });
        if (!newest?.url) throw new BillingUnavailable("The payment page has no address");
        return { url: newest.url, endsAt: date(newest.expires_at) };
      }),
    portal: (customerId: string, returnUrl: string) =>
      providerErrors(
        async () => (await stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl })).url,
      ),
    setCancellation: (subscriptionId: string, cancel: boolean) =>
      providerErrors(() => stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: cancel })),
    /** What the person pays now for this many seats. Seats that this month was paid for already cost nothing. */
    quoteSeats: ({ subscriptionId, seatItemId, seats, paidSeats }: ProviderSubscription, count: number) =>
      providerErrors(async () => {
        if (count <= paidSeats) return 0;
        const preview = await stripe.invoices.createPreview({
          subscription: subscriptionId,
          subscription_details: {
            items: [{ id: seatItemId, quantity: seats + count - paidSeats }],
            proration_behavior: "always_invoice",
          },
        });
        // The preview can also contain the next period, which is not paid now.
        return preview.lines.data.filter(isProration).reduce((sum, line) => sum + lineWithTax(line), 0);
      }),
    /**
     * More seats are paid now, for the rest of the month. Fewer seats are not refunded, so they can come back this
     * month without another charge. Returns the page for a payment that needs the person. Until they pay there, the
     * provider keeps the old number.
     */
    setSeats: ({ subscriptionId, seatItemId, seats, paidSeats, paidUntil }: ProviderSubscription, count: number) =>
      providerErrors(async () => {
        const metadata = { paidSeats: String(paidSeats), paidUntil: String(paidUntil.getTime() / 1000) };
        const changeForFree = (quantity: number) =>
          stripe.subscriptionItems.update(seatItemId, { quantity, proration_behavior: "none", metadata });
        const buy = (behavior: "pending_if_incomplete" | "error_if_incomplete") =>
          stripe.subscriptions.update(subscriptionId, {
            items: [{ id: seatItemId, quantity: count }],
            proration_behavior: "always_invoice",
            payment_behavior: behavior,
            expand: ["latest_invoice"],
          });
        const free = Math.min(count, paidSeats);
        if (free !== seats) await changeForFree(free);
        if (count === free) return undefined;
        if (free !== seats) {
          // A payment that waits for the person would leave the free seats in the next bill, also if they never pay.
          await buy("error_if_incomplete").catch(async (error) => {
            if (error instanceof Stripe.errors.StripeError && error.statusCode === 402) {
              await changeForFree(seats);
              throw new PaymentNotCompleted();
            }
            // Without a clear answer, the payment can still go through. Going back could take away seats that are paid.
            if ((await stripe.subscriptionItems.retrieve(seatItemId)).quantity !== count) throw error;
          });
          return undefined;
        }
        const { pending_update: pending, latest_invoice: invoice } = await buy("pending_if_incomplete");
        if (!pending) return undefined;
        if (!invoice || typeof invoice === "string" || !invoice.hosted_invoice_url)
          throw new BillingUnavailable("The payment for the seats has no page");
        return invoice.hosted_invoice_url;
      }),
    /** Customers of this service with a subscription that has not ended. */
    customers: () =>
      providerErrors(async () => {
        const found = new Map<string, string>();
        const seen = new Set<string>();
        for await (const { customer } of stripe.subscriptions.list({ limit: 100, expand: ["data.customer"] })) {
          if (typeof customer === "string" || customer.deleted) continue;
          const { accountId, service: owner } = customer.metadata;
          if (!accountId || owner !== service) continue;
          if (seen.has(accountId))
            console.error(JSON.stringify({ event: "billing.subscription.duplicate", accountId }));
          seen.add(accountId);
          found.set(customer.id, accountId);
        }
        return found;
      }),
    /** The customer that a signed event is about. */
    async readEvent(payload: string, signature: string) {
      const event = await stripe.webhooks.constructEventAsync(payload, signature, config.eventSecret).catch(() => {
        throw new InvalidBillingEvent("Invalid signature");
      });
      switch (event.type) {
        case "checkout.session.completed":
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
        case "invoice.paid":
        case "invoice.payment_failed":
          return customerOf(event.data.object.customer);
        default:
          return undefined;
      }
    },
  };
};
export type StripeBilling = ReturnType<typeof createStripeBilling>;
