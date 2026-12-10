import { describe, expect, it } from "bun:test";
import {
  browserPaintCacheIdentity,
  browserSessionStorageKey,
  browserSessionWebSocketProtocols,
  clearBrowserSession,
  takeBrowserLoginCode,
  waitForBrowserLoginLink,
} from "./browser-session";

it("creates isolated paint namespaces without a secure-context UUID API", () => {
  const previous = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined });
  try {
    const first = browserPaintCacheIdentity("http://http-fixture.invalid");
    expect(first.length).toBeGreaterThan(0);
    expect(browserPaintCacheIdentity("http://other-fixture.invalid")).not.toBe(first);
  } finally {
    Object.defineProperty(crypto, "randomUUID", { configurable: true, value: previous });
  }
});

it("scopes credentials to the selected API runtime, including its port", () => {
  const page = "http://localhost:19840/projects";
  expect(browserSessionStorageKey("/", page)).toBe(browserSessionStorageKey("http://localhost:19840", page));
  expect(browserSessionStorageKey("http://localhost:19841", page)).not.toBe(browserSessionStorageKey("/", page));
  expect(browserSessionStorageKey("ws://localhost:19840/v1/terminals", page)).toBe(browserSessionStorageKey("/", page));
});

describe("browser login links", () => {
  it("takes the single-use code out of the URL fragment", () => {
    expect(takeBrowserLoginCode("#browser-login=one-time")).toEqual({ code: "one-time", hash: "" });
  });

  it("keeps other fragment values", () => {
    expect(takeBrowserLoginCode("#browser-login=one-time&panel=terminal")).toEqual({
      code: "one-time",
      hash: "#panel=terminal",
    });
  });

  it("leaves a fragment without a code unchanged", () => {
    expect(takeBrowserLoginCode("#panel=terminal")).toEqual({ code: null, hash: "#panel=terminal" });
  });
});

describe("browser session WebSocket protocols", () => {
  it("offers the plain protocol first so the server never echoes the secret", () => {
    expect(browserSessionWebSocketProtocols("browser-secret")).toEqual(["pstdio", "pstdio.bearer.browser-secret"]);
  });

  it("offers no protocols without a session", () => {
    expect(browserSessionWebSocketProtocols(undefined)).toBeUndefined();
  });
});

it("waits for the initial native login link without accepting unrelated fragment changes", async () => {
  const target = Object.assign(new EventTarget(), { location: { hash: "#panel=terminal" } });
  const login = waitForBrowserLoginLink(target);
  let settled = false;
  void login.then(() => {
    settled = true;
  });
  target.location.hash = "#panel=files";
  target.dispatchEvent(new Event("hashchange"));
  await Promise.resolve();
  expect(settled).toBe(false);
  target.location.hash = "#panel=files&browser-login=one-time";
  target.dispatchEvent(new Event("hashchange"));
  expect(await login).toEqual({ code: "one-time", hash: "#panel=files" });
});

it("a rejected old session cannot retire another window's replacement credential and display namespace", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  const origin = "http://replacement-session.invalid:19840";
  const key = browserSessionStorageKey(origin);
  values.set(key, "replacement");
  values.set(`${key}.paint-cache`, "replacement-namespace");
  values.set("pstdio.paint-account:replacement-namespace", "replacement-account");
  values.set(browserSessionStorageKey("http://other-runtime.invalid"), "other-secret");
  try {
    expect(clearBrowserSession("previous", origin)).toBe(false);
    expect(values.get(key)).toBe("replacement");
    expect(values.get(`${key}.paint-cache`)).toBe("replacement-namespace");
    expect(values.get("pstdio.paint-account:replacement-namespace")).toBe("replacement-account");
    expect(clearBrowserSession("replacement", origin)).toBe(true);
    expect(values.has(key)).toBe(false);
    expect(values.has(`${key}.paint-cache`)).toBe(false);
    expect(values.has("pstdio.paint-account:replacement-namespace")).toBe(false);
    expect(values.get(browserSessionStorageKey("http://other-runtime.invalid"))).toBe("other-secret");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
