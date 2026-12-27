import { expect, test } from "bun:test";
import { createProjectParticipant, createSessionApprovalCheck } from "./project-participant";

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
  let grantId = "grant";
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
          grantId,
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
  grantId = "replacement";
  expect(await check()).toBeNull();
  current = { ...login, accountId: "new-person", token: "new-token" };
  expect(await check()).toBeNull();
  expect(await participant("local")()).toBeNull();
});

test("team approvals need a verified owner and a fresh grant while local projects still work offline", async () => {
  let active = true;
  const check = createSessionApprovalCheck(
    { teamProjects: async () => [{ projectId: "shared", accountId: "team", managerOrigin: "https://manager.test" }] },
    () => async () => (active ? { personId: "person", deviceId: "device" } : null),
  );
  expect(await check("shared", false)).toBe(false);
  expect(await check("shared", true)).toBe(true);
  active = false;
  expect(await check("shared", true)).toBe(false);
  expect(await check("local", false)).toBe(true);
});
