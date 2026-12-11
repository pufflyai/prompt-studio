import { describe, expect, test } from "bun:test";
import { createBrowserSessions, isRuntimeRequestAuthorized } from "./runtime-auth";

const origin = "http://127.0.0.1:43123";

const createSecurity = (now?: () => number) => {
  const browserSessions = createBrowserSessions(now);
  const secret = browserSessions.redeemLoginCode(browserSessions.createLoginCode({ owner: true }))!;
  return { browserSessions, secret, security: { browserSessions, origin: () => origin, token: "runtime-secret" } };
};

describe("runtime request authentication", () => {
  test("rejects a valid browser session sent from a foreign origin", () => {
    const { secret, security } = createSecurity();
    const request = new Request(`${origin}/v1/projects`, {
      headers: { authorization: `Bearer ${secret}`, origin: "http://127.0.0.1:5173" },
    });

    expect(isRuntimeRequestAuthorized(request, security)).toBe(false);
  });
});

describe("browser sessions", () => {
  test("redeem a login code only once", () => {
    const { browserSessions } = createSecurity();
    const code = browserSessions.createLoginCode();

    expect(browserSessions.redeemLoginCode(code)).toBeString();
    expect(browserSessions.redeemLoginCode(code)).toBeNull();
    expect(browserSessions.redeemLoginCode("unknown-code")).toBeNull();
  });

  test("do not redeem an expired login code", () => {
    let now = 1_000;
    const { browserSessions } = createSecurity(() => now);
    const code = browserSessions.createLoginCode();

    now += 60_000;

    expect(browserSessions.redeemLoginCode(code)).toBeNull();
  });
});

test("only a signed-in browser authenticates an owner, regardless of claimed source", async () => {
  const { isRuntimeBrowserAuthorized } = await import("./runtime-auth");
  const { secret, security } = createSecurity();
  const request = (credential: string) =>
    new Request("http://127.0.0.1/", { headers: { authorization: `Bearer ${credential}` } });
  expect(isRuntimeBrowserAuthorized(request(secret), security)).toBe(true);
  expect(isRuntimeBrowserAuthorized(request("runtime-secret"), security)).toBe(false);
  expect(isRuntimeBrowserAuthorized(request("made-up-owner"), security)).toBe(false);
});

test("ordinary browser sign-in never becomes owner identity", async () => {
  const { isRuntimeBrowserAuthorized } = await import("./runtime-auth");
  const browserSessions = createBrowserSessions();
  const secret = browserSessions.redeemLoginCode(browserSessions.createLoginCode())!;
  const request = new Request("http://127.0.0.1/", { headers: { authorization: `Bearer ${secret}` } });
  const security = { token: "runtime-secret", browserSessions };
  expect(isRuntimeRequestAuthorized(request, security)).toBe(true);
  expect(isRuntimeBrowserAuthorized(request, security)).toBe(false);
});
