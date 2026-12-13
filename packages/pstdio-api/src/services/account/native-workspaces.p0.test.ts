import { expect, test } from "bun:test";
import { createNativeWorkspaceRequests, workspaceSession } from "./native-workspaces";

const original = {
  managerOrigin: "https://cloud.example.test/accounts",
  relayOrigin: "https://cloud.example.test/relay",
  accountId: "account",
  deviceId: "device",
  token: "previous-fixture-credential",
};

test("a queued workspace stop cannot dispatch after signing back into the same account", async () => {
  let requested = false;
  const request = createNativeWorkspaceRequests({
    current: async () => ({ ...original, token: "new-fixture-credential" }),
    manager: async () => {
      requested = true;
      throw new Error("This operation must stop before requesting account authority");
    },
    shutdown: new AbortController().signal,
  });

  await expect(
    request({
      expected: workspaceSession(original),
      method: "POST",
      path: "/v1/workspaces/a9baf306-4959-4aea-8937-007945067117/cancel",
    }),
  ).rejects.toThrow("The Cloud account changed");
  expect(requested).toBe(false);
});
