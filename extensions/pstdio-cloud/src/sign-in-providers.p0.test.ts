import { expect, test } from "bun:test";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import type { cloudCommands } from "./project-state";
import { openSignIn, signInProviders } from "./sign-in-providers";

test("the picker waits for signed-out discovery and only offers supported choices", () => {
  const previous = {
    managerOrigin: "https://cloud.example.test/accounts",
    deploymentOrigin: null,
    activeManagerOrigin: null,
  };
  const switched = { ...previous, signInProviders: ["github" as const] };
  expect(signInProviders({ ...previous, activeManagerOrigin: previous.managerOrigin })).toBeUndefined();
  expect(signInProviders(previous)).toEqual(["google", "microsoft"]);
  expect(signInProviders(switched)).toEqual(["github"]);
  const failed = { ...previous, signInProviders: [] };
  expect(signInProviders(failed)).toEqual([]);
});

test.each([
  true,
  false,
])("the installed webview SDK preserves GitHub and cancels mismatched attempts (matches=%s)", async (matches) => {
  const calls: unknown[] = [];
  const url = `https://accounts.example.test/v1/native-login${matches ? "?provider=github" : ""}`;
  const client = createWebviewClient<typeof cloudCommands>({
    extensionId: "pstdio.cloud",
    call: async <T>(method: string, params?: unknown) => {
      calls.push({ method, params });
      return { id: "attempt", url } as T;
    },
    onEvent: () => () => {},
  });
  const start = openSignIn(client, "github");
  if (matches) await start;
  else await expect(start).rejects.toThrow("Update Prompt Studio");
  expect(calls[0]).toMatchObject({ method: "account.manage", params: { op: "login", provider: "github" } });
  expect(calls).toHaveLength(2);
  if (matches) expect(calls[1]).toMatchObject({ method: "navigation.open" });
  else expect(calls[1]).toEqual({ method: "account.manage", params: { op: "cancelLogin", id: "attempt" } });
});

test("failed browser navigation cancels the verified attempt", async () => {
  const calls: unknown[] = [];
  const client = createWebviewClient<typeof cloudCommands>({
    extensionId: "pstdio.cloud",
    call: async <T>(method: string, params?: unknown) => {
      calls.push({ method, params });
      if (method === "navigation.open") throw new Error("Cannot open browser");
      return { id: "attempt", url: "https://accounts.example.test/v1/native-login?provider=github" } as T;
    },
    onEvent: () => () => {},
  });
  await expect(openSignIn(client, "github")).rejects.toThrow("Cannot open browser");
  expect(calls).toHaveLength(3);
  expect(calls[2]).toEqual({ method: "account.manage", params: { op: "cancelLogin", id: "attempt" } });
});
