import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudDeploymentOriginSchema, readManagerOrigin } from "./cloud-deployment-settings";
import { createNativeStore } from "./native-store";

const hosted = {
  accountId: "alex",
  deviceId: "device",
  managerOrigin: "https://base.prompt.studio/accounts",
  relayOrigin: "https://base.prompt.studio/relay",
  token: "fixture-credential",
};

test("a confirmed Cloud switch updates the choice and clears the old login atomically", async () => {
  const temp = await mkdtemp(join(tmpdir(), "cloud-deployment-settings-"));
  const file = join(temp, "account.json");
  try {
    const store = createNativeStore(file);
    await store.save(hosted);
    const expected = await store.readDeployment();
    const anotherLogin = { ...hosted, token: "renewed-fixture-credential" };
    await store.save(anotherLogin);
    expect(await store.selectDeployment(expected, "https://cloud.example.test", true)).toBe(false);
    expect(await store.read()).toEqual(anotherLogin);
    expect(await store.selectDeployment(await store.readDeployment(), "https://cloud.example.test", true)).toBe(true);
    const reopened = createNativeStore(file);
    expect(await reopened.readDeployment()).toEqual({ deploymentOrigin: "https://cloud.example.test", login: null });
    await reopened.save({ ...hosted, managerOrigin: "https://cloud.example.test/accounts" });
    await reopened.forget(hosted.token);
    expect(await reopened.readDeployment()).toEqual({ deploymentOrigin: "https://cloud.example.test", login: null });
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
});

test("explicit account paths take precedence over a selected Cloud deployment", () => {
  const deployment = "https://cloud.example.test";
  expect(readManagerOrigin(undefined, deployment)).toBe(`${deployment}/accounts`);
  expect(readManagerOrigin("https://operator.example.test/identity", deployment)).toBe(
    "https://operator.example.test/identity",
  );
  expect(cloudDeploymentOriginSchema.safeParse(`${deployment}/accounts`).success).toBe(false);
  expect(cloudDeploymentOriginSchema.safeParse("http://cloud.example.test").success).toBe(false);
  expect(cloudDeploymentOriginSchema.parse(`${deployment}/`)).toBe(deployment);
});
