import { expect, test } from "bun:test";
import { requireResourceAccess } from "./resource-access";

test("approval fails closed on older hosts and when a grant is withdrawn after preview", async () => {
  const resource = { type: "card", id: "one" };
  const check = () => requireResourceAccess(resources, resource, "approve");
  const participant = {
    personId: "person",
    displayName: "Member",
    deviceId: "device",
    actor: { kind: "human" as const },
  };
  let granted = true;
  const resources = {
    checkAccess: async () =>
      granted ? { allowed: true as const, participant } : { allowed: false as const, reason: "Removed" },
  };
  expect(await check()).toEqual(participant);
  granted = false;
  await expect(check()).rejects.toThrow("Removed");
  await expect(requireResourceAccess({}, resource, "approve")).rejects.toThrow("unavailable");
});
