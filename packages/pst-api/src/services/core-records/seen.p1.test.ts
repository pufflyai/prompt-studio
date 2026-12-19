import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { seenOwnerId, seenStoreFor } from "../../features/activity/resource-seen";
import { createAppRecordsServices } from "../records/service";
import type { PrivateRecordOwner } from "./preferences-store";

test("Records seen selection preserves anonymous locality, private ownership and reopen without account transfer", async () => {
  const home = mkdtempSync(join(tmpdir(), "records-seen-"));
  const db = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(db.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "other", name: "Other" });
  let active: PrivateRecordOwner | undefined;
  let activeController: AbortController | undefined;
  const open = () =>
    createAppRecordsServices({
      home,
      storageRoot: join(home, "bytes"),
      deviceId: "device-a",
      local,
      privateOwner: async () => active,
    });
  let manager = open();
  const legacySelected = () => {
    throw new Error("Legacy seen storage was selected");
  };
  const seen = (projectId: string, principal: string) =>
    seenStoreFor(
      {
        extensionApiMode: recordsExtensionApi,
        resourceSeenRecords: manager.core.seen,
        get extensionStorageService() {
          return legacySelected();
        },
        get environmentService() {
          return legacySelected();
        },
      },
      projectId,
      principal,
    );
  const login = (accountId: string) => {
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    active = { owner: { managerOrigin: "https://manager.test", accountId }, signal: controller.signal };
    return seenOwnerId(active.owner);
  };
  const logout = () => {
    activeController?.abort();
    active = undefined;
  };
  const head = (revision: string, lineage = "lineage") => ({
    resource: { extensionId: "example.tasks", type: "ticket", id: "one", projectId: "p" },
    stamp: { lineage, revision },
  });
  const request = (revision: string, provider = "provider", lineage = "lineage") => ({
    ...head(revision, lineage),
    provider,
  });
  try {
    const anonymous = await seen("p", seenOwnerId(null));
    await anonymous.acknowledge(head("5"), "provider");
    expect((await anonymous.query([request("6")]))[0]?.changedSinceSeen).toBe(true);
    const aliceId = login("alice");
    await expect(anonymous.query([request("6")])).rejects.toThrow("Reader changed");
    const alice = await seen("p", aliceId);
    expect((await alice.query([request("6")]))[0]?.changedSinceSeen).toBe(false);
    await alice.acknowledge(head("10"), "provider");
    await Promise.all([alice.acknowledge(head("3"), "provider"), alice.acknowledge(head("8"), "provider")]);
    expect(
      (await alice.query([request("11"), request("11", "other"), request("11", "provider", "new-lineage")])).map(
        (row) => row.changedSinceSeen,
      ),
    ).toEqual([true, false, false]);
    expect((await alice.query([request("10")]))[0]?.changedSinceSeen).toBe(false);
    const bobId = login("bob");
    await expect(alice.acknowledge(head("20"), "provider")).rejects.toThrow();
    const bob = await seen("p", bobId);
    expect((await bob.query([request("11")]))[0]?.changedSinceSeen).toBe(false);
    await bob.acknowledge(head("20"), "provider");
    await expect(seen("p", aliceId)).rejects.toThrow("Reader changed");
    logout();
    await expect(bob.query([request("21")])).rejects.toThrow();
    expect((await (await seen("p", seenOwnerId(null))).query([request("6")]))[0]?.changedSinceSeen).toBe(true);
    await manager.records.close();
    manager = open();
    const reopenedAnonymous = await seen("p", seenOwnerId(null));
    expect((await reopenedAnonymous.query([request("6")]))[0]?.changedSinceSeen).toBe(true);
    login("alice");
    const reopenedAlice = await seen("p", aliceId);
    expect((await reopenedAlice.query([request("11")]))[0]?.changedSinceSeen).toBe(true);
    const otherProject = await seen("other", aliceId);
    expect(
      (await otherProject.query([{ ...request("11"), resource: { ...head("11").resource, projectId: "other" } }]))[0]
        ?.changedSinceSeen,
    ).toBe(false);
    await expect(
      reopenedAlice.query([{ ...request("11"), resource: { ...head("11").resource, projectId: "other" } }]),
    ).rejects.toThrow("project");
  } finally {
    logout();
    await manager.records.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  }
});
