import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, createSqliteSessionsAppService, openSqliteDatabase } from "pstdio-db/sqlite";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { historyItemId, historyOwnerKey } from "./identity";

test("one related history query pins its namespace before account changes and scopes its next cursor", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-query-scope-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const alice = { managerOrigin: "https://manager.example", accountId: "alice" };
  const bob = { ...alice, accountId: "bob" };
  let active = alice;
  let changeDuringRead = false;
  const manager = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    local,
    deviceId: "device-a",
    privateOwner: async () => {
      const owner = active;
      if (changeDuringRead) {
        changeDuringRead = false;
        active = bob;
      }
      return { owner, signal: new AbortController().signal };
    },
  });
  const sessions = createSqliteSessionsAppService(connection.db, manager.core.links, {
    onCleanupError: (error) => {
      throw error;
    },
    onRepaired: () => {},
  });
  try {
    const ref = coreItemReference("core", "history-workspace", historyItemId("workspace", "device-a", "weak"));
    for (const owner of [alice, bob]) {
      active = owner;
      for (let i = 0; i < 2; i++) {
        const id = `${owner.accountId}-${i}`;
        await sessions.create({ id, project_id: "p", title: id, agent: "test", status: "completed" });
        await manager.records
          .forOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId: historyOwnerKey(owner) } })
          .commit({
            operationId: `context-${id}`,
            edits: [
              {
                id: historyItemId("session", "device-a", id),
                kind: "history-session",
                set: {
                  "/links": {
                    [`context:${ref.target}`]: {
                      ...ref.details,
                      targetDeviceId: "device-a",
                      target: { type: "workspace", extensionId: "pstdio", id: "weak" },
                    },
                  },
                },
              },
            ],
          });
      }
    }
    active = alice;
    changeDuringRead = true;
    const target = { type: "workspace", extensionId: "pstdio", id: "weak" };
    const first = await manager.core.links.relatedLocalIds("session", "p", target, { limit: 1 });
    expect(first.ids).toHaveLength(1);
    expect(first.ids[0]).toMatch(/^alice-/);
    expect(first.next).not.toBeNull();
    await expect(
      manager.core.links.relatedLocalIds("session", "p", target, { limit: 1, after: first.next! }),
    ).rejects.toThrow("another related history query");
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
