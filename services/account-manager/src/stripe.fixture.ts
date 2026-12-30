import Stripe from "stripe";

interface PretendSubscription {
  id: string;
  customer: string;
  created: number;
  status: string;
  quantity: number;
  amount: number;
  metadata: Record<string, string>;
  cancelAtPeriodEnd: boolean;
}

interface PretendSession {
  id: string;
  customer: string;
  quantity: number;
  status: string;
  created: number;
  expires_at: number;
  url: string;
  metadata: Record<string, string>;
}

class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const eventSecret = "whsec_fixture_only";
const product = "product-seat";

/** Answers like Stripe for the calls that the account service makes. The amounts are invented. */
export const pretendStripe = () => {
  const state = {
    down: false,
    /** Customers that somebody changed by hand, so that reading them fails. */
    unreadable: new Set<string>(),
    periodStart: Math.floor(Date.now() / 1000),
    periodEnd: Math.floor(Date.UTC(2030, 4, 17) / 1000),
    amount: 700,
    taxBehavior: "inclusive",
    customers: new Map<string, { email?: string; metadata: Record<string, string> }>(),
    subscriptions: [] as PretendSubscription[],
    sessions: [] as PretendSession[],
    seatChanges: [] as { quantity: number; proration: string }[],
    /** The bank asks the person to confirm the next payment for more seats. */
    asksToConfirm: false,
    /** The answer to a payment for more seats gets lost, before or after the seats changed. */
    losesAnswer: undefined as "before" | "after" | undefined,
    /** Tax on top of the price, in the preview of a payment. */
    taxOnTop: 0,
    /** Runs before a change of seats is made. */
    beforeChange: undefined as (() => Promise<unknown>) | undefined,
  };
  let next = 1;
  const run = crypto.randomUUID();
  const id = (kind: string) => `${kind}_${next++}_${run}`;
  const list = (data: unknown[]) => ({ object: "list", data, has_more: false });
  const price = (amount: number) => ({
    id: "price_seat",
    object: "price",
    currency: "eur",
    unit_amount: amount,
    tax_behavior: state.taxBehavior,
    recurring: { interval: "month" },
    product,
  });
  const subscription = (row: PretendSubscription, expand = false) => ({
    id: row.id,
    object: "subscription",
    customer: expand ? { id: row.customer, object: "customer", ...state.customers.get(row.customer) } : row.customer,
    created: row.created,
    status: row.status,
    cancel_at: null,
    cancel_at_period_end: row.cancelAtPeriodEnd,
    items: list([
      {
        id: `item-${row.id}`,
        quantity: row.quantity,
        current_period_start: state.periodStart,
        current_period_end: state.periodEnd,
        metadata: row.metadata,
        price: price(row.amount),
      },
    ]),
  });
  const find = (subscriptionId: string) => state.subscriptions.find((row) => row.id === subscriptionId)!;

  const answers: Record<string, (form: URLSearchParams, target: string) => unknown> = {
    "GET prices": () => price(state.amount),
    "POST customers": (form) => {
      const customer = id("customer");
      const metadata = { accountId: form.get("metadata[accountId]")!, service: form.get("metadata[service]")! };
      state.customers.set(customer, { email: form.get("email") ?? undefined, metadata });
      return { id: customer, object: "customer" };
    },
    "GET customers": (query) => {
      const accountId = /metadata\["accountId"\]:"([^"]+)"/.exec(query.get("query")!)![1];
      const service = /metadata\["service"\]:"([^"]+)"/.exec(query.get("query")!)![1];
      const found = [...state.customers].filter(
        ([, { metadata }]) => metadata.accountId === accountId && metadata.service === service,
      );
      return list(found.map(([customer]) => ({ id: customer, object: "customer" })));
    },
    "GET subscriptions": (query) => {
      const customer = query.get("customer");
      if (customer && state.unreadable.has(customer)) throw new Refused("This customer cannot be read");
      const rows = state.subscriptions.filter((row) =>
        customer ? row.customer === customer : row.status !== "canceled",
      );
      return list(rows.map((row) => subscription(row, !customer)));
    },
    "POST subscriptions": async (form, target) => {
      const row = find(target);
      if (form.has("cancel_at_period_end")) row.cancelAtPeriodEnd = form.get("cancel_at_period_end") === "true";
      if (!form.has("items[0][quantity]")) return subscription(row);
      const latest = { id: id("invoice"), hosted_invoice_url: "https://pay.example.test/confirm" };
      if (state.asksToConfirm && form.get("payment_behavior") === "error_if_incomplete")
        throw new Refused("The payment needs the person", 402);
      if (state.asksToConfirm) return { ...subscription(row), pending_update: {}, latest_invoice: latest };
      if (state.losesAnswer === "before") throw new Refused("The answer got lost");
      const quantity = Number(form.get("items[0][quantity]"));
      row.quantity = quantity;
      state.seatChanges.push({ quantity, proration: form.get("proration_behavior")! });
      if (state.losesAnswer === "after") throw new Refused("The answer got lost");
      return { ...subscription(row), pending_update: null, latest_invoice: latest };
    },
    // Half of the month is left. The next period is in the preview too.
    "POST invoices/create_preview": (form) => {
      const row = find(form.get("subscription")!);
      const quantity = Number(form.get("subscription_details[items][0][quantity]"));
      const line = (amount: number, proration: boolean) => ({
        amount,
        taxes: [
          { amount: 1, tax_behavior: "inclusive" },
          ...(state.taxOnTop ? [{ amount: amount * state.taxOnTop, tax_behavior: "exclusive" }] : []),
        ],
        parent: { subscription_item_details: { proration } },
      });
      return {
        lines: list([
          line((-row.quantity * row.amount) / 2, true),
          line((quantity * row.amount) / 2, true),
          line(quantity * row.amount, false),
        ]),
      };
    },
    "GET subscription_items": (_query, target) => ({
      id: target,
      quantity: find(target.replace("item-", "")).quantity,
    }),
    "POST subscription_items": async (form, target) => {
      await state.beforeChange?.();
      const quantity = Number(form.get("quantity"));
      const row = find(target.replace("item-", ""));
      row.quantity = quantity;
      for (const key of ["paidSeats", "paidUntil"])
        if (form.has(`metadata[${key}]`)) row.metadata[key] = form.get(`metadata[${key}]`)!;
      state.seatChanges.push({ quantity, proration: form.get("proration_behavior")! });
      return { id: target };
    },
    "GET checkout/sessions": (query) =>
      list(state.sessions.filter((row) => row.customer === query.get("customer") && row.status === "open")),
    "POST checkout/sessions": (form, target) => {
      const known = state.sessions.find((row) => row.id === target);
      if (known) {
        if (known.status !== "open") throw new Refused("Only open pages can expire");
        known.status = "expired";
        return known;
      }
      if (form.get("adaptive_pricing[enabled]") !== "false") throw new Refused("The page would convert the price");
      const quantity = Number(form.get("line_items[0][quantity]"));
      const sessionId = id("session");
      const url = `https://pay.example.test/${sessionId}`;
      const metadata = { price: form.get("metadata[price]")!, seats: form.get("metadata[seats]")! };
      const customer = form.get("customer")!;
      const expires_at = Math.floor(Date.now() / 1000) + 86_400;
      const session = { id: sessionId, customer, quantity, status: "open", created: next, expires_at, url, metadata };
      state.sessions.push(session);
      return session;
    },
    "POST billing_portal/sessions": (form) => ({
      id: id("portal"),
      url: `https://pay.example.test/portal/${form.get("customer")}`,
    }),
  };
  const answer = async (request: Request) => {
    const url = new URL(request.url);
    const [, resource, target] = /^\/v1\/((?:checkout\/|billing_portal\/)?[a-z_]+(?:\/create_preview)?)\/?([^/]*)/.exec(
      url.pathname,
    )!;
    const input = request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams;
    return answers[`${request.method} ${resource}`](input, target);
  };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) =>
      state.down
        ? Response.json({ error: { type: "api_error", message: "Down" } }, { status: 400 })
        : answer(request).then(Response.json, (error: unknown) => {
            if (!(error instanceof Refused)) throw error;
            const type = error.status === 402 ? "card_error" : "invalid_request_error";
            return Response.json({ error: { type, message: error.message } }, { status: error.status });
          }),
  });

  return {
    state,
    config: {
      secret: "sk_test_fixture",
      eventSecret,
      seatPriceId: "price_seat",
      address: server.url.origin,
    },
    /** Pays on the page that was opened last, or on another one. */
    pay(session = state.sessions.at(-1)!) {
      if (session.status !== "open") throw new Error("The payment page is closed");
      session.status = "complete";
      const row = {
        id: id("subscription"),
        customer: session.customer,
        created: next,
        status: "active",
        quantity: session.quantity,
        amount: state.amount,
        metadata: {},
        cancelAtPeriodEnd: false,
      };
      state.subscriptions.push(row);
      return row;
    },
    async event(type: string, customer: string, secret = eventSecret) {
      const body = JSON.stringify({ id: id("event"), object: "event", type, data: { object: { customer } } });
      const signature = await new Stripe("sk_test_fixture").webhooks.generateTestHeaderStringAsync({
        payload: body,
        secret,
      });
      return { body, signature };
    },
    close: () => server.stop(true),
  };
};
