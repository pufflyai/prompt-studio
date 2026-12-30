import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  billingCancellationSchema,
  billingLinkSchema,
  billingSeatsQuoteSchema,
  billingSeatsResultSchema,
  billingSeatsSchema,
  billingStatusSchema,
} from "pst-sync-contracts";
import type { createNativeBilling } from "../../services/account/native-billing";
import type { AppBindings } from "../../types";
import { expectedAccountIdentity, expectedAccountQuery, readExpectedAccount } from "./read-identity";

const tags = ["Account"];
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const responses = <T extends z.ZodType>(description: string, schema: T) => ({
  200: { description, ...json(schema) },
  400: { description: "The payment request was refused.", ...json(z.object({ error: z.string() })) },
});
const request = { body: { required: true, ...json(z.strictObject({ expected: expectedAccountIdentity.optional() })) } };
const seatsRequest = {
  body: { required: true, ...json(billingSeatsSchema.extend({ expected: expectedAccountIdentity.optional() })) },
};
const page = responses("A payment page to open in the browser.", billingLinkSchema);

export function registerBillingRoutes(
  routes: OpenAPIHono<AppBindings>,
  service: ReturnType<typeof createNativeBilling>,
) {
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/billing",
      description: "Read the subscription of the signed-in person. Null means that the Cloud service has no payments.",
      tags,
      request: { query: expectedAccountQuery },
      responses: responses("The subscription.", billingStatusSchema.nullable()),
    }),
    async (c) => {
      c.header("cache-control", "no-store");
      return c.json(await service.status(readExpectedAccount(c.req.valid("query")), c.req.raw.signal), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/billing/checkout",
      tags,
      request: seatsRequest,
      responses: page,
    }),
    async (c) => {
      const { seats, expected } = c.req.valid("json");
      return c.json(await service.checkout(seats, expected), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/billing/seats",
      description: "Read what a number of seats costs now, and with each next payment.",
      tags,
      request: {
        query: expectedAccountQuery.safeExtend({ seats: z.coerce.number().pipe(billingSeatsSchema.shape.seats) }),
      },
      responses: responses("The costs.", billingSeatsQuoteSchema),
    }),
    async (c) => {
      c.header("cache-control", "no-store");
      const query = c.req.valid("query");
      return c.json(await service.quoteSeats(query.seats, readExpectedAccount(query), c.req.raw.signal), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/billing/seats",
      description: "Change the number of seats. More seats are paid at once.",
      tags,
      request: seatsRequest,
      responses: responses(
        "The subscription, and a payment page if the payment needs the person.",
        billingSeatsResultSchema,
      ),
    }),
    async (c) => {
      const { seats, expected } = c.req.valid("json");
      return c.json(await service.setSeats(seats, expected), 200);
    },
  );
  routes.openapi(
    createRoute({ method: "post", path: "/account/billing/portal", tags, request, responses: page }),
    async (c) => c.json(await service.portal(c.req.valid("json").expected), 200),
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/billing/cancellation",
      description: "End the subscription at the end of the paid time, or keep it.",
      tags,
      request: {
        body: {
          required: true,
          ...json(billingCancellationSchema.extend({ expected: expectedAccountIdentity.optional() })),
        },
      },
      responses: responses("The subscription.", billingStatusSchema),
    }),
    async (c) => {
      const { cancel, expected } = c.req.valid("json");
      return c.json(await service.setCancellation(cancel, expected), 200);
    },
  );
}
