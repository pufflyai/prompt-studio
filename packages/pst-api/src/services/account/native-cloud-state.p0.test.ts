import { expect, test } from "bun:test";
import type { TeamAccount } from "pst-sync-contracts";
import { createNativeCloudState } from "./native-cloud-state";

const login = {
  managerOrigin: "https://manager.fixture.test",
  relayOrigin: "https://relay.fixture.test",
  accountId: "person",
  deviceId: "laptop",
  token: "device-credential-fixture-only",
};
const team = (role: TeamAccount["role"]): TeamAccount => ({
  accountId: role,
  name: role,
  role,
  features: { relay: true },
});

test("only an owner's access surely continued while a project moved to another team", async () => {
  const followed: Record<string, unknown> = {};
  const moved = { movedFrom: { plans: ["earlier"] }, grantIds: { plans: "grant" } };
  await createNativeCloudState().load({
    login,
    current: async () => login,
    reject: async () => {},
    catalog: {
      readCloud: async ({ accountId, userId }) => ({
        managerOrigin: login.managerOrigin,
        accountId,
        userId,
        deviceId: login.deviceId,
        credential: login.token,
        features: { relay: true },
        projectDeletion: true,
        ids: [],
        deletions: [],
        ...moved,
      }),
    },
    teams: {
      read: async () => [team("owner"), team("member")],
      acceptDiscovery: async () => true,
      follower: () => async (accountId, roster) => {
        followed[accountId] = roster;
      },
      forgetDeparted: async () => {},
    },
    signal: new AbortController().signal,
  });
  expect(followed.owner).toEqual(moved);
  expect(followed.member).toEqual({ movedFrom: moved.movedFrom });
});
