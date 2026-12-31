import { z } from "zod";

/** Amounts are in the smallest unit of the currency. They always come from the payment provider. */
const amountSchema = z.int().nonnegative();
export const billingLineSchema = z.strictObject({
  kind: z.enum(["seat"]),
  count: z.int().positive(),
  amount: amountSchema,
  total: amountSchema,
});

/**
 * The subscription of the signed-in person. Without one, the lines show what a new one costs for the people who need
 * a seat. `usedSeats` counts those people: the person, and everyone in the teams they own.
 * `late` means that a payment failed. Cloud stays on until `pausesOn`.
 */
export const billingStatusSchema = z.strictObject({
  state: z.enum(["none", "active", "late", "ended"]),
  currency: z.string().length(3),
  interval: z.enum(["month", "year"]),
  taxIncluded: z.boolean(),
  lines: z.array(billingLineSchema),
  total: amountSchema,
  usedSeats: z.int().positive(),
  nextPayment: z.iso.datetime().optional(),
  endsOn: z.iso.datetime().optional(),
  pausesOn: z.iso.datetime().optional(),
});

/** A page of the payment provider that opens in the browser. */
export const billingLinkSchema = z.strictObject({ url: z.url({ protocol: /^https$/ }) });
/** How many seats the person wants in total. */
export const billingSeatsSchema = z.strictObject({ seats: z.int().positive().max(1000) });
/**
 * What a number of seats costs: `dueNow` for the rest of the paid time, and `total` for each next payment. Up to
 * `paidSeats` cost nothing now.
 */
export const billingSeatsQuoteSchema = billingSeatsSchema.extend({
  dueNow: amountSchema,
  total: amountSchema,
  paidSeats: billingSeatsSchema.shape.seats,
});
/** With `url`, the payment needs the person. The new seats start when they paid on that page. */
export const billingSeatsResultSchema = z.strictObject({
  status: billingStatusSchema,
  url: billingLinkSchema.shape.url.optional(),
});
export const billingCancellationSchema = z.strictObject({ cancel: z.boolean() });

export type BillingStatus = z.infer<typeof billingStatusSchema>;
export type BillingSeatsQuote = z.infer<typeof billingSeatsQuoteSchema>;
export type BillingSeatsResult = z.infer<typeof billingSeatsResultSchema>;
