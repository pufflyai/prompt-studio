import { expect, test } from "bun:test";
import { parseManagerAuthConfig } from "./auth-config";
import { authenticationConfig } from "./manager-authentication.fixture";
import { fixtureMicrosoftClient } from "./oauth-code.fixture";

const base = { ...authenticationConfig("unused"), googleClientId: undefined, googleClientSecret: undefined };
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
