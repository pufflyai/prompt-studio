import Stripe from "stripe";

interface PretendSubscription {
  id: string;
  customer: string;
  created: number;
  status: string;
  quantity: number;
  amount: number;
  cancelAtPeriodEnd: boolean;
}

const eventSecret = "whsec_fixture_only";
const product = "product-seat";
const periodEnd = Math.floor(Date.UTC(2030, 4, 17) / 1000);

/** Answers like Stripe for the calls that the account service makes. The amounts are invented. */
export const pretendStripe = () => {
  const state = {
    down: false,
    amount: 700,
    customers: new Map<string, { email?: string; metadata: Record<string, string> }>(),
    subscriptions: [] as PretendSubscription[],
    sessions: [] as { id: string; customer: string; quantity: number; status: string }[],
    seatChanges: [] as { quantity: number; proration: string }[],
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
    tax_behavior: "inclusive",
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
      { id: `item-${row.id}`, quantity: row.quantity, current_period_end: periodEnd, price: price(row.amount) },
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
    "GET subscriptions": (query) => {
      const customer = query.get("customer");
      const rows = state.subscriptions.filter((row) =>
        customer ? row.customer === customer : row.status !== "canceled",
      );
      return list(rows.map((row) => subscription(row, !customer)));
    },
    "POST subscriptions": (form, target) => {
      find(target).cancelAtPeriodEnd = form.get("cancel_at_period_end") === "true";
      return subscription(find(target));
    },
    "POST subscription_items": (form, target) => {
      const quantity = Number(form.get("quantity"));
      find(target.replace("item-", "")).quantity = quantity;
      state.seatChanges.push({ quantity, proration: form.get("proration_behavior")! });
      return { id: target };
    },
    "GET checkout/sessions": (query) =>
      list(state.sessions.filter((row) => row.customer === query.get("customer") && row.status === "open")),
    "POST checkout/sessions": (form, target) => {
      const known = state.sessions.find((row) => row.id === target);
      if (known) {
        known.status = "expired";
        return known;
      }
      const quantity = Number(form.get("line_items[0][quantity]"));
      const session = { id: id("session"), customer: form.get("customer")!, quantity, status: "open" };
      state.sessions.push(session);
      return { id: session.id, url: `https://pay.example.test/${session.id}` };
    },
    "POST billing_portal/sessions": (form) => ({
      id: id("portal"),
      url: `https://pay.example.test/portal/${form.get("customer")}`,
    }),
  };
  const answer = async (request: Request) => {
    const url = new URL(request.url);
    const [, resource, target] = /^\/v1\/((?:checkout\/|billing_portal\/)?[a-z_]+)\/?([^/]*)/.exec(url.pathname)!;
    const input = request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams;
    return answers[`${request.method} ${resource}`](input, target);
  };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) =>
      state.down
        ? Response.json({ error: { type: "api_error", message: "Down" } }, { status: 400 })
        : Response.json(await answer(request)),
  });

  return {
    state,
    config: {
      secret: "sk_test_fixture",
      eventSecret,
      seatPriceId: "price_seat",
      address: server.url.origin,
    },
    /** Pays on the page that was opened last. */
    pay() {
      const session = state.sessions.at(-1)!;
      if (session.status !== "open") throw new Error("The payment page is closed");
      session.status = "complete";
      const row = {
        id: id("subscription"),
        customer: session.customer,
        created: next,
        status: "active",
        quantity: session.quantity,
        amount: state.amount,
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
