import { expect, test } from "bun:test";
import { startBrowserSession } from "./startup-session";

test("session creation authenticates a cold launch without a second round trip", async () => {
  const calls: string[] = [];
  const signedIn = await startBrowserSession("one-use", {
    claim: async (code) => {
      calls.push(code);
      return "new-session";
    },
    store: (secret) => calls.push(secret),
    checkExisting: async () => {
      throw new Error("unexpected readiness probe");
    },
  });
  expect(signedIn).toBe(true);
  expect(calls).toEqual(["one-use", "new-session"]);
});

test("absence, rejection or failed persistence of a login code still requires checking the current session", async () => {
  for (const code of [null, "expired", "storage-blocked"]) {
    let checked = false;
    const signedIn = await startBrowserSession(code, {
      claim: async (value) => {
        if (value === "expired") throw new Error();
        return "secret";
      },
      store: () => {
        throw new Error("storage blocked");
      },
      checkExisting: async () => {
        checked = true;
        return false;
      },
    });
    expect(signedIn).toBe(false);
    expect(checked).toBe(true);
  }
});
