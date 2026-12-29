import { z } from "zod";

/** Amounts are in the smallest unit of the currency. They always come from the payment provider. */
const amountSchema = z.int().nonnegative();
const priceTermsSchema = z.strictObject({
  currency: z.string().length(3),
  interval: z.enum(["month", "year"]),
  taxIncluded: z.boolean(),
});

export const billingPricesSchema = priceTermsSchema.extend({
  seat: z.strictObject({ amount: amountSchema }),
});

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
export const billingStatusSchema = priceTermsSchema.extend({
  state: z.enum(["none", "active", "late", "ended"]),
  lines: z.array(billingLineSchema),
  total: amountSchema,
  nextPayment: z.iso.datetime().optional(),
  endsOn: z.iso.datetime().optional(),
  pausesOn: z.iso.datetime().optional(),
});

/** A page of the payment provider that opens in the browser. */
export const billingLinkSchema = z.strictObject({ url: z.url() });
export const billingCancellationSchema = z.strictObject({ cancel: z.boolean() });

export type BillingPrices = z.infer<typeof billingPricesSchema>;
export type BillingStatus = z.infer<typeof billingStatusSchema>;
