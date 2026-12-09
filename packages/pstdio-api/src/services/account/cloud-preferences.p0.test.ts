import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeAccount } from "./native-account";
import { createNativeStore } from "./native-store";

test("Cloud is opt-in and a pause retains the device login and custom manager", async () => {
  const root = await mkdtemp(join(tmpdir(), "cloud-preferences-"));
  const file = join(root, "account.json");
  const environment = { get: async () => ({ environmentId: "device" }) };
  const makeAccount = () => createNativeAccount({ file, environment, projects: { get: async () => null } });
  const account = makeAccount();
  try {
    expect((await account.cloudPreferences()).enabled).toBe(false);
    const store = createNativeStore(file);
    await store.save({
      managerOrigin: "https://accounts.example.test",
      relayOrigin: "https://relay.example.test",
      accountId: "owner",
      deviceId: "device",
      token: "local-test-credential",
    });
    expect((await account.cloudPreferences()).enabled).toBe(true);
    await account.updateCloudPreferences({ enabled: false, managerOrigin: "https://cloud.example.test/accounts/" });
    expect(await account.status()).toMatchObject({ cloudPaused: true, login: { accountId: "owner" } });
    expect((await store.read())?.accountId).toBe("owner");

    const reopened = makeAccount();
    try {
      expect(await reopened.cloudPreferences()).toEqual({
        enabled: false,
        managerOrigin: "https://cloud.example.test/accounts",
      });
      expect(await reopened.status()).toMatchObject({ cloudPaused: true, login: { accountId: "owner" } });
    } finally {
      await reopened.close();
    }
  } finally {
    await account.close();
    await rm(root, { recursive: true, force: true });
  }
});
