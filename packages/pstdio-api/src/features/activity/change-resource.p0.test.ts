import { expect, test } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { admitChangeResource } from "./change-resource";

const device = { ownerId: "owner", id: "other-mac", name: "Other Mac" };
const syncingDeps = {
  sessionService: { get: async () => null },
  personalHistoryService: {
    reference: async () => ({ device }),
    getSession: async () => null,
  },
} as unknown as ExtensionsRouteDeps;
const ref = { type: "session", extensionId: "pstdio", projectId: "project", id: "remote" };

test("a synced session reference whose session has not arrived yet is skipped, not an error", async () => {
  expect(await admitChangeResource(syncingDeps, "project", ref, "pstdio")).toBeUndefined();
});

test("an explicitly requested device still has to match an arrived session", async () => {
  await expectRejection(admitChangeResource(syncingDeps, "project", { ...ref, device }, "pstdio")).toThrow(
    "Resource device is unavailable.",
  );
});
