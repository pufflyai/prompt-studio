import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { historyItemId, historyOwnerKey } from "./identity";
import { compareHistoryReferenceCursors } from "./relations-cursors";

test("terminal repair clears tied private and active-local witnesses and preserves unrelated weak references", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-repair-tie-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const owner = { managerOrigin: "https://manager.example", accountId: "alice" };
  const manager = createAppRecordsServices({ home, storageRoot: join(home, "storage"), local, deviceId: "device-a" });
  try {
    local.sessions.create({ id: "s", project_id: "p", title: "Session" });
    local.history.claim("session", "s", "p", owner);
    local.history.claim("workspace", "target", "p", owner);
    const edge = (id: string) => {
      const ref = coreItemReference("core", "history-workspace", historyItemId("workspace", "device-a", id));
      return [
        `context:${ref.target}`,
        { ...ref.details, targetDeviceId: "device-a", target: { type: "workspace", extensionId: "pstdio", id } },
      ] as const;
    };
    const links = Object.fromEntries([edge("target"), edge("weak")]);
    const id = historyItemId("session", "device-a", "s");
    const privateRecords = manager.records.forOwner({
      projectId: "p",
      ownerId: "core",
      space: { type: "private", userId: historyOwnerKey(owner) },
    });
    const localRecords = manager.records.forOwner({
      projectId: "p",
      ownerId: "core",
      space: { type: "local-unclaimed" },
    });
    for (const records of [privateRecords, localRecords])
      await records.commit({
        operationId: "source-copy",
        edits: [
          {
            id,
            kind: "history-session",
            set: {
              "/localSource": { kind: "session", deviceId: "device-a", entityId: "s" },
              "/links": links,
            },
          },
        ],
      });
    await privateRecords.commit({
      operationId: "terminal-target",
      edits: [{ id: historyItemId("workspace", "device-a", "target"), kind: "history-workspace", delete: true }],
    });
    await manager.core.history.repair("p", owner);
    for (const records of [privateRecords, localRecords]) {
      const value = (await records.get(id))!.value.links;
      expect(Object.keys(value as object)).toEqual([edge("weak")[0]]);
    }
    expect(await privateRecords.get(historyItemId("workspace", "device-a", "weak"))).toBeUndefined();
    expect(local.history.owner("workspace", "weak")).toBeNull();
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("metadata cursor merging uses SQLite UTF8 binary order for source identities", () => {
  const prefix = ["core:history-item-a", "context"] as const;
  const left: [string, string, string] = [...prefix, "core:\uE000"];
  const right: [string, string, string] = [...prefix, "core:😀"];
  expect(compareHistoryReferenceCursors(left, right)).toBeLessThan(0);
  expect(compareHistoryReferenceCursors(right, left)).toBeGreaterThan(0);
});
