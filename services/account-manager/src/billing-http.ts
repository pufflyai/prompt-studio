import { billingCancellationSchema, billingSeatsSchema } from "pst-sync-contracts";
import { z } from "zod";
import { BillingRefused, BillingUnavailable, InvalidBillingEvent } from "./billing-errors";
import { billingPage, billingPageHeaders } from "./billing-page";
import { readBearer } from "./device-http";
import type { createManagerAuthentication } from "./manager-authentication";
import { DeviceAccessDenied } from "./renewal-errors";

type Authentication = ReturnType<typeof createManagerAuthentication>;
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });

const route = async (auth: Authentication, request: Request, path: string) => {
  const { billing, devices } = auth;
  if (!billing) return json({ error: "This service has no payments" }, 404);
  const action = `${request.method} ${path.slice("/v1/billing".length)}`;
  if (action === "GET /return")
    return new Response(billingPage(new URL(request.url).searchParams.get("result") === "paid"), {
      headers: billingPageHeaders,
    });
  if (action === "POST /events") {
    await billing.receiveEvent(await request.text(), request.headers.get("stripe-signature") ?? "");
    return json({ ok: true });
  }
  const token = readBearer(request);
  if (!token) throw new DeviceAccessDenied();
  const { accountId } = await devices.identity(token);
  if (action === "GET ") return json(await billing.status(accountId));
  if (action === "GET /seats") {
    const seats = Number(new URL(request.url).searchParams.get("seats"));
    return json(await billing.quoteSeats(accountId, billingSeatsSchema.parse({ seats }).seats));
  }
  if (action === "POST /seats") {
    const { seats } = billingSeatsSchema.parse(await request.json());
    return json(await billing.setSeats(accountId, seats));
  }
  if (action === "POST /checkout") {
    const { seats } = billingSeatsSchema.parse(await request.json());
    return json(await billing.checkout(accountId, seats), 201);
  }
  if (action === "POST /portal") return json(await billing.portal(accountId), 201);
  if (action === "POST /cancellation") {
    const { cancel } = billingCancellationSchema.parse(await request.json());
    return json(await billing.setCancellation(accountId, cancel));
  }
  return json({ error: "Method not allowed" }, 405);
};

export const billingHttp = async (auth: Authentication, request: Request, path: string) => {
  if (path !== "/v1/billing" && !path.startsWith("/v1/billing/")) return null;
  try {
    return await route(auth, request, path);
  } catch (error) {
    if (error instanceof DeviceAccessDenied) return json({ error: "Authentication unavailable" }, 401);
    if (error instanceof BillingRefused) return json({ error: error.message }, error.status);
    if (error instanceof InvalidBillingEvent || error instanceof z.ZodError || error instanceof SyntaxError)
      return json({ error: "Invalid request" }, 400);
    if (error instanceof BillingUnavailable) {
      console.error(JSON.stringify({ event: "billing.unavailable", reason: error.message }));
      return json({ error: "The payment service is not available. Try again later." }, 503);
    }
    throw error;
  }
};
