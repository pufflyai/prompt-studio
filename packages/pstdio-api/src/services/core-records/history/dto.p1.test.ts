import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { jsonSchema } from "pstdio-sync-contracts";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { historyItemId, historyOwnerKey } from "./identity";
import { createHistoryQueries } from "./queries";

test("remote history DTOs use validated query identity and current outgoing and incoming relations", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-dto-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const owner = { managerOrigin: "https://manager.example", accountId: "alice" };
  const bob = { ...owner, accountId: "bob" };
  const manager = createAppRecordsServices({ home, storageRoot: join(home, "storage"), local, deviceId: "receiver" });
  const query = createHistoryQueries({
    records: manager.records,
    projectId: "p",
    owner,
    deviceId: "receiver",
    ...{ relations: manager.core.history },
  });
  try {
    const row = local.sessions.create({ id: "s", project_id: "p", title: "Local Bob" });
    local.history.claim("session", "s", "p", bob);
    const edge = (kind: "session" | "workspace", deviceId: string, id: string) => {
      const ref = coreItemReference("core", `history-${kind}`, historyItemId(kind, deviceId, id));
      return {
        key: `context:${ref.target}`,
        value: {
          ...ref.details,
          targetDeviceId: deviceId,
          target: {
            type: kind,
            extensionId: "pstdio",
            projectId: "p",
            id,
            device: { ownerId: owner.accountId, id: deviceId, name: deviceId },
          },
        },
      };
    };
    const outgoing = edge("workspace", "target-device", "target");
    const incoming = edge("session", "source-device", "s");
    await manager.records
      .forOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId: historyOwnerKey(owner) } })
      .commit({
        operationId: "remote-dto-sources",
        edits: [
          {
            id: historyItemId("session", "source-device", "s"),
            kind: "history-session",
            replace: {
              projectId: "p",
              userId: historyOwnerKey(owner),
              deviceId: "source-device",
              entityId: "s",
              revision: 1,
              updatedAt: row.updated_at,
              archived: false,
              workspaceId: null,
              row: jsonSchema.parse({
                ...row,
                title: "Alice snapshot",
                anchors_json: [{ type: "workspace", extensionId: "pstdio", id: "stale" }],
              }),
              transcript: null,
              links: { [outgoing.key]: outgoing.value },
            },
          },
          {
            id: historyItemId("workspace", "incoming-device", "incoming"),
            kind: "history-workspace",
            set: {
              "/localSource": { kind: "workspace", deviceId: "incoming-device", entityId: "incoming" },
              "/row": { name: "Incoming workspace" },
              "/links": { [incoming.key]: incoming.value },
            },
          },
        ],
      });
    const snapshot = await query.session("s", "source-device");
    const dto = snapshot?.row as Record<string, unknown> | undefined;
    expect(dto?.title).toBe("Alice snapshot");
    expect(dto?.device).toMatchObject({ ownerId: "alice", id: "source-device" });
    expect(dto?.anchors_json).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "target", device: expect.objectContaining({ id: "target-device" }) }),
        expect.objectContaining({
          id: "incoming",
          device: expect.objectContaining({ ownerId: "alice", id: "incoming-device" }),
        }),
      ]),
    );
    expect((dto?.anchors_json as { id: string }[]).some(({ id }) => id === "stale")).toBe(false);
    expect((await query.sessions({ limit: 1, count: true })).rows[0]?.row).toMatchObject({
      anchors_json: dto?.anchors_json,
    });
    expect(local.history.owner("session", "s")?.owner).toEqual(bob);
    expect(local.sessions.get("s")?.title).toBe("Local Bob");
  } finally {
    query.close();
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
