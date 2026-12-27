import { expect, test } from "bun:test";
import { createProjectParticipant } from "./project-participant";

test("the manager must still admit the original team grant and device on every check", async () => {
  const login = {
    accountId: "person",
    deviceId: "device",
    managerOrigin: "https://manager.test",
    relayOrigin: "https://relay.test",
    token: "local-secret",
    email: "private@example.test",
  };
  let current = login;
  let accepted = true;
  const queries: unknown[] = [];
  const participant = createProjectParticipant({
    readLogin: async () => current,
    copies: {
      teamAdmissions: async () => [
        {
          managerOrigin: login.managerOrigin,
          projectId: "project",
          accountId: "team",
          deviceId: "device",
          userId: "person",
          grantId: "grant",
        },
      ],
    },
    call: async (path, body) => {
      queries.push({ path, body });
      if (!accepted) throw new Error("revoked");
      return { token: "earlier-grant", expiresAt: new Date(Date.now() + 300000).toISOString() };
    },
  });
  const check = participant("project");
  expect(await check()).toEqual({ personId: "person", deviceId: "device" });
  accepted = false;
  expect(await check()).toBeNull();
  expect(queries).toEqual(
    Array(2).fill({
      path: "/v1/environment-access",
      body: { accountId: "team", workbenchId: "project", grantId: "grant" },
    }),
  );
  accepted = true;
  current = { ...login, accountId: "new-person", token: "new-token" };
  expect(await check()).toBeNull();
  expect(await participant("local")()).toBeNull();
});
