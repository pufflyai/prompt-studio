import { expect, test } from "bun:test";
import { parseManagerAuthConfig } from "./auth-config";
import { billingConfigFromEnvironment } from "./billing-stripe";
import { readCloudAccess } from "./database";
import { authenticationConfig } from "./manager-authentication.fixture";
import { fixtureMicrosoftClient } from "./oauth-code.fixture";

const base = { ...authenticationConfig("unused"), googleClientId: undefined, googleClientSecret: undefined };

test("Cloud access accepts only the two supported values", () => {
  expect(readCloudAccess(undefined)).toBe("granted");
  expect(readCloudAccess("everyone")).toBe("everyone");
  expect(() => readCloudAccess("yes")).toThrow("CLOUD_ACCESS must be granted or everyone");
});

const github = { clientId: "github", clientSecret: "secret" };
test("each provider can stand alone and partial credentials or unpinned organization policies fail closed", () => {
  expect(parseManagerAuthConfig({ ...base, microsoft: fixtureMicrosoftClient }).microsoft).toEqual(
    fixtureMicrosoftClient,
  );
  expect(parseManagerAuthConfig({ ...base, github }).github).toEqual(github);
  for (const config of [
    base,
    { ...base, github: { ...github, userIds: ["9007199254740992"] } },
    { ...base, github, googleClientId: "partial" },
    { ...base, github: { ...github, organization: "example" } },
    { ...base, github: { ...github, organizationId: "123" } },
    { ...base, github, signInAllowlist: [{ email: "user@example.org" }] },
  ]) {
    expect(() => parseManagerAuthConfig(config)).toThrow("Invalid authentication configuration");
  }
});

test("payments accept only complete test mode settings", () => {
  const env = {
    BILLING_PROVIDER: "stripe",
    BILLING_SECRET: "sk_test_fixture",
    BILLING_EVENT_SECRET: "whsec_fixture",
    BILLING_SEAT_PRICE_ID: "price_fixture",
  };
  expect(billingConfigFromEnvironment({})).toBeUndefined();
  expect(billingConfigFromEnvironment(env)).toEqual({
    secret: "sk_test_fixture",
    eventSecret: "whsec_fixture",
    seatPriceId: "price_fixture",
  });
  for (const [change, message] of [
    [{ BILLING_PROVIDER: "other" }, "BILLING_PROVIDER must be stripe"],
    [{ BILLING_EVENT_SECRET: "" }, "BILLING_PROVIDER requires BILLING_EVENT_SECRET"],
    [{ BILLING_SECRET: "sk_live_fixture" }, "BILLING_SECRET must be a test mode key"],
    [{ CLOUD_ACCESS: "everyone" }, "BILLING_PROVIDER cannot be used with CLOUD_ACCESS=everyone"],
  ] as const)
    expect(() => billingConfigFromEnvironment({ ...env, ...change })).toThrow(message);
});
