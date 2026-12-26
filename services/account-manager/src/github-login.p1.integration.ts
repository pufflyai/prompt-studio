import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAuthorityFixture, deviceProfile } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";
import { oauthBrowserCookie } from "./oauth-code.fixture";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("GitHub-only sign-in requires active membership and binds device enrollment to the GitHub identity", async () => {
  const config = {
    ...authenticationConfig(fixture.databaseUrl),
    googleClientId: undefined,
    googleClientSecret: undefined,
    github: { clientId: "test-client", clientSecret: "test-secret", organization: "example", userIds: ["12345"] },
  };
  const auth = implementation.createManagerAuthentication(config);
  const handle = implementation.createManagerHandler(auth, config.origin);
  const original = globalThis.fetch;
  let membership = "pending";
  let checks = 0;
  globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: "fixture-access", token_type: "bearer", scope: "read:org,user:email" });
    if (url === "https://api.github.com/user") {
      if (membership === "offline") throw new Error("Offline");
      return Response.json({
        id: membership === "other" ? 98765 : 12345,
        login: "tester",
        email: "tester@example.net",
      });
    }
    if (url === "https://api.github.com/user/emails")
      return Response.json([{ email: "tester@example.net", verified: true, primary: true }]);
    if (url === "https://api.github.com/user/memberships/orgs/example") {
      checks++;
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture-access");
      if (membership === "unavailable") return new Response(null, { status: 503 });
      return Response.json({ state: membership, organization: { login: "Example" }, user: { id: 12345 } });
    }
    throw new Error("Unexpected OAuth request");
  }, original);
  const get = (url: URL, cookie = "") => handle(new Request(url, { headers: { cookie } }));
  const login = async () => {
    const url = new URL("/v1/native-login", config.origin);
    url.searchParams.set("callback", "http://127.0.0.1:54321/callback");
    url.searchParams.set("provider", "github");
    url.searchParams.set("state", crypto.randomUUID());
    const start = await get(url);
    const authorize = new URL(start.headers.get("location")!);
    expect(authorize.origin).toBe("https://github.com");
    expect(authorize.searchParams.get("scope")?.split(" ")).toContain("read:org");
    const callback = new URL(authorize.searchParams.get("redirect_uri")!);
    expect(callback.pathname).toBe("/api/auth/callback/github");
    callback.searchParams.set("code", "fixture-code");
    callback.searchParams.set("state", authorize.searchParams.get("state")!);
    return get(callback, oauthBrowserCookie(start));
  };
  try {
    expect(auth.supportsSignIn("google")).toBe(false);
    expect(auth.supportsSignIn("github")).toBe(true);
    expect((await login()).headers.get("location")).not.toContain("/native-callback");
    membership = "active";
    const response = await login();
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.pathname).toBe("/v1/native-callback");
    const completed = await get(redirect, oauthBrowserCookie(response));
    const code = new URL(completed.headers.get("location")!).searchParams.get("code");
    expect(code).toBeTruthy();
    const post = (path: string, body: unknown, token?: string) =>
      handle(
        new Request(new URL(path, config.origin), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: config.origin,
            ...(token && { authorization: `Bearer ${token}` }),
          },
          body: JSON.stringify(body),
        }),
      );
    const exchange = await post("/api/auth/one-time-token/verify", { token: code });
    const { session } = (await exchange.json()) as { session: { token: string } };
    const device = deviceProfile();
    expect((await post("/v1/device-login", { ...device, provider: "google" }, session.token)).status).toBe(401);
    expect((await post("/v1/device-login", { ...device, provider: "github" }, session.token)).status).toBe(201);
    for (membership of ["unavailable", "other", "offline"]) {
      const denied = await login();
      expect(denied.headers.get("location")).toContain("/native-error");
    }
    expect(checks).toBe(3);
  } finally {
    globalThis.fetch = original;
    await auth.close();
  }
});
