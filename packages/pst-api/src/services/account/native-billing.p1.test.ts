import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BillingStatus } from "pst-sync-contracts";
import { createAccountRoutes } from "../../features/account/routes";
import { createAccountHostFixture } from "./native-host.fixture";
import { createNativeStore } from "./native-store";

const plan: BillingStatus = {
  state: "none",
  currency: "eur",
  interval: "month",
  taxIncluded: true,
  lines: [{ kind: "seat", count: 1, amount: 700, total: 700 }],
  total: 700,
  usedSeats: 1,
};

let root: string;
let host: Awaited<ReturnType<typeof createAccountHostFixture>>;
let service: ReturnType<typeof Bun.serve>;
let relay: boolean;
let answer: (path: string, body?: unknown) => Response;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "native-billing-"));
  relay = false;
  answer = () => Response.json(plan);
  service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname, search } = new URL(request.url);
      if (pathname.startsWith("/v1/billing"))
        return answer(
          pathname.slice("/v1/billing".length) + search,
          request.method === "POST" ? await request.json() : undefined,
        );
      const answers: Record<string, unknown> = {
        "/v1/teams": [],
        "/v1/account": { features: { relay }, projectDeletion: true },
        "/v1/project-deletions": [],
        "/v1/workbenches": [],
      };
      return Response.json(answers[pathname] ?? { ok: true });
    },
  });
  host = await createAccountHostFixture(root);
  const origin = service.url.origin;
  await createNativeStore(host.file).save({
    accountId: "person",
    deviceId: (await host.deps.environmentService.get()).environmentId,
    token: "device-credential-fixture-only",
    managerOrigin: origin,
    relayOrigin: origin,
  });
  await host.account.refresh();
});
afterEach(async () => {
  await host.close();
  await service.stop(true);
  await rm(root, { recursive: true, force: true });
});

const ask = async (method: string, path = "", body?: unknown) => {
  const response = await createAccountRoutes(host.account).request(`/account/billing${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
};

test("Cloud is on as soon as the app reads a new subscription", async () => {
  expect(await ask("GET")).toEqual({ status: 200, body: plan });
  expect((await host.account.status()).features).toEqual({ relay: false });
  relay = true;
  answer = () => Response.json({ ...plan, state: "active" });
  expect((await ask("GET")).body.state).toBe("active");
  expect((await host.account.status()).features).toEqual({ relay: true });
});

test("a service without payments has no subscription to show", async () => {
  answer = () => Response.json({ error: "This service has no payments" }, { status: 404 });
  expect(await ask("GET")).toEqual({ status: 200, body: null });
  expect(await ask("POST", "/checkout", { seats: 2 })).toEqual({
    status: 400,
    body: { error: "This Cloud service has no payments" },
  });
});

test("payment pages open only for the expected account and only over https", async () => {
  const calls: unknown[] = [];
  answer = (path, body) => {
    calls.push([path, body]);
    return Response.json({ url: "https://pay.example.test/session" }, { status: 201 });
  };
  expect(await ask("POST", "/checkout", { seats: 2 })).toEqual({
    status: 200,
    body: { url: "https://pay.example.test/session" },
  });
  expect((await ask("POST", "/portal", {})).status).toBe(200);
  const other = { accountId: "somebody-else", managerOrigin: service.url.origin };
  expect(await ask("POST", "/checkout", { seats: 2, expected: other })).toEqual({
    status: 400,
    body: { error: "The signed-in account changed" },
  });
  expect(calls).toEqual([
    ["/checkout", { seats: 2 }],
    ["/portal", {}],
  ]);
  answer = () => Response.json({ url: "javascript:alert(1)" }, { status: 201 });
  expect((await ask("POST", "/checkout", { seats: 2 })).status).toBe(400);
});

test("the person sees what seats cost before buying them", async () => {
  const calls: unknown[] = [];
  const status = { ...plan, state: "active" };
  answer = (path, body) => {
    calls.push([path, body]);
    return Response.json(
      body ? { status, url: "https://pay.example.test/confirm" } : { seats: 3, dueNow: 700, total: 2100, paidSeats: 2 },
    );
  };
  expect((await ask("GET", "/seats?seats=3")).body).toEqual({ seats: 3, dueNow: 700, total: 2100, paidSeats: 2 });
  expect((await ask("POST", "/seats", { seats: 3 })).body).toEqual({ status, url: "https://pay.example.test/confirm" });
  expect((await ask("GET", "/seats?seats=0")).status).toBe(400);
  expect(calls).toEqual([
    ["/seats?seats=3", undefined],
    ["/seats", { seats: 3 }],
  ]);
});

test("the person reads why a payment request was refused", async () => {
  answer = () => new Response("", { status: 409 });
  expect((await ask("POST", "/checkout", { seats: 2 })).body.error).toBe("This account already has a subscription");
  expect((await ask("POST", "/cancellation", { cancel: true })).body.error).toBe("This account has no subscription");
  expect((await ask("POST", "/seats", { seats: 3 })).body.error).toBe("Only a paid subscription can change its seats");
  answer = () => new Response("", { status: 422 });
  for (const path of ["/seats", "/checkout"])
    expect((await ask("POST", path, { seats: 1 })).body.error).toBe("Everyone in your teams needs a seat");
  for (const [status, reason] of [
    [402, "The payment was not completed. Go back to the seats you already paid for first, then add more."],
    [423, "Another change to your seats is not finished yet. Try again in a moment."],
  ] as const) {
    answer = () => new Response("", { status });
    expect((await ask("POST", "/seats", { seats: 3 })).body.error).toBe(reason);
  }
  answer = () => new Response("", { status: 503 });
  expect((await ask("GET")).body.error).toBe("The payment service is not available. Try again later.");
});
