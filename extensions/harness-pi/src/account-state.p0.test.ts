import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelRuntime, readStoredCredential } from "@earendil-works/pi-coding-agent";
import { authenticatePiAccount, getPiAccountState } from "./account-state";

const originalToken = process.env.COPILOT_GITHUB_TOKEN;
const setup = async (anthropicKey?: string) => {
  const root = mkdtempSync(join(tmpdir(), "pi-store-"));
  const authPath = join(root, "auth.json");
  if (anthropicKey) await Bun.write(authPath, JSON.stringify({ anthropic: { type: "api_key", key: anthropicKey } }));
  const modelRuntime = await ModelRuntime.create({
    authPath,
    modelsPath: null,
    modelsStorePath: join(root, "models"),
    allowModelNetwork: false,
  });
  cleanup = async () => {
    await modelRuntime.dispose();
    rmSync(root, { recursive: true, force: true });
  };
  return { modelRuntime, authPath };
};
let cleanup: () => Promise<void>;
afterEach(async () => {
  await cleanup?.();
  if (originalToken === undefined) delete process.env.COPILOT_GITHUB_TOKEN;
  else process.env.COPILOT_GITHUB_TOKEN = originalToken;
});

test("Pi stores and removes keys through its native store and scopes readiness to the model provider", async () => {
  delete process.env.COPILOT_GITHUB_TOKEN;
  const accounts = await setup();
  const channel = {
    signal: new AbortController().signal,
    emit: async () => {},
    request: async () => "  fixture-key\n",
  };
  await authenticatePiAccount(accounts, { action: "login", provider: "anthropic", method: "api_key" }, channel);
  expect(readStoredCredential("anthropic", accounts.authPath)).toEqual({ type: "api_key", key: "fixture-key" });
  expect((await getPiAccountState(accounts, "anthropic/claude-sonnet-4-6")).status).toBe("signed_in");
  expect((await getPiAccountState(accounts, "openai/gpt-5")).status).toBe("signed_out");
  await authenticatePiAccount(accounts, { action: "logout", provider: "anthropic" }, channel);
  expect(readStoredCredential("anthropic", accounts.authPath)).toBeUndefined();
  await authenticatePiAccount(accounts, { action: "logout" }, channel);
});

test("Pi keeps externally managed Copilot credentials outside native logout", async () => {
  process.env.COPILOT_GITHUB_TOKEN = "fixture-ci-token";
  const accounts = await setup();
  const state = await getPiAccountState(accounts, "github-copilot/gpt-5");
  expect(state.status).toBe("signed_in");
  expect(state.providers.find((provider) => provider.id === "github-copilot")?.canLogout).toBe(false);
  await expect(
    authenticatePiAccount(
      accounts,
      { action: "logout", provider: "github-copilot" },
      {
        signal: new AbortController().signal,
        emit: async () => {},
        request: async () => {
          throw new Error("Managed accounts must not prompt for native logout.");
        },
      },
    ),
  ).rejects.toThrow("managed outside");
  expect(process.env.COPILOT_GITHUB_TOKEN).toBe("fixture-ci-token");
  expect(await accounts.modelRuntime.listCredentials()).toEqual([]);
});

test("Pi discovers OAuth providers registered by its native extensions and relays their callback choices", async () => {
  const accounts = await setup();
  const credentials = { access: "fixture-access", refresh: "fixture-refresh", expires: Date.now() + 60_000 };
  accounts.modelRuntime.registerProvider("fixture-oauth", {
    oauth: {
      name: "Fixture OAuth",
      login: async (callbacks) => {
        callbacks.onAuth({ url: "https://example.test/sign-in" });
        callbacks.onDeviceCode({ verificationUri: "https://example.test/device", userCode: "FIXTURE-CODE" });
        expect(await callbacks.onSelect?.({ message: "Organization", options: [{ id: "team", label: "Team" }] })).toBe(
          "team",
        );
        expect(await callbacks.onPrompt({ message: "Authorization code" })).toBe("fixture-code");
        return credentials;
      },
      refreshToken: async () => credentials,
      getApiKey: () => "fixture-access",
    },
  });
  const prompts: unknown[] = [];
  try {
    await authenticatePiAccount(
      accounts,
      { action: "login", provider: "fixture-oauth", method: "oauth" },
      {
        signal: new AbortController().signal,
        emit: async (prompt) => {
          prompts.push(prompt);
        },
        request: async (question) => (question.type === "select" ? "team" : "fixture-code"),
      },
    );
    expect(prompts).toContainEqual({ type: "browser", url: "https://example.test/sign-in", message: undefined });
    expect(prompts).toContainEqual({
      type: "browser",
      url: "https://example.test/device",
      message: expect.stringContaining("FIXTURE-CODE"),
    });
    expect(readStoredCredential("fixture-oauth", accounts.authPath)).toMatchObject({
      type: "oauth",
      access: "fixture-access",
    });
  } finally {
    accounts.modelRuntime.unregisterProvider("fixture-oauth");
  }
});

test("an unresolved stored key is signed out and can still be removed", async () => {
  const accounts = await setup("!exit 1");
  const state = await getPiAccountState(accounts, "anthropic/claude-opus-5-6");
  expect(state.status).toBe("signed_out");
  expect(state.providers.find((provider) => provider.id === "anthropic")?.canLogout).toBe(true);
});
