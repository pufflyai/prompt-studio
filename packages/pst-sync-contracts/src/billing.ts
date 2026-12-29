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
 * The subscription of the signed-in person. Without one, the lines show what a new one costs.
 * `late` means that a payment failed. Cloud stays on until `pausesOn`.
 */
export const billingStatusSchema = z.strictObject({
  state: z.enum(["none", "active", "late", "ended"]),
  currency: z.string().length(3),
  interval: z.enum(["month", "year"]),
  taxIncluded: z.boolean(),
  lines: z.array(billingLineSchema),
  total: amountSchema,
  nextPayment: z.iso.datetime().optional(),
  endsOn: z.iso.datetime().optional(),
  pausesOn: z.iso.datetime().optional(),
});

/** A page of the payment provider that opens in the browser. */
export const billingLinkSchema = z.strictObject({ url: z.url({ protocol: /^https$/ }) });
export const billingCancellationSchema = z.strictObject({ cancel: z.boolean() });

export type BillingStatus = z.infer<typeof billingStatusSchema>;
