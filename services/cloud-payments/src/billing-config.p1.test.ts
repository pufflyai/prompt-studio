import { expect, test } from "bun:test";
import { billingConfigFromEnvironment } from "./billing-stripe";

test("payments accept only complete test mode settings", () => {
  const env = {
    BILLING_SECRET: "sk_test_fixture",
    BILLING_EVENT_SECRET: "whsec_fixture",
    BILLING_SEAT_PRICE_ID: "price_fixture",
  };
  expect(billingConfigFromEnvironment(env)).toEqual({
    secret: "sk_test_fixture",
    eventSecret: "whsec_fixture",
    seatPriceId: "price_fixture",
  });
  for (const [change, message] of [
    [{ BILLING_EVENT_SECRET: "" }, "Payments require BILLING_EVENT_SECRET"],
    [{ BILLING_SECRET: "sk_live_fixture" }, "BILLING_SECRET must be a test mode key"],
    [{ CLOUD_ACCESS: "everyone" }, "Payments cannot be used with CLOUD_ACCESS=everyone"],
  ] as const)
    expect(() => billingConfigFromEnvironment({ ...env, ...change })).toThrow(message);
});
