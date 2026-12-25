import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { historyReferenceWriter } from "../core-records/history/references";
import { createHistoryReferences, historyReferenceName, historyReferenceOwner } from "../personal-history/references";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

const device = { ownerId: "remote-owner", id: "remote-device", name: "Laptop" };
const ref = { type: "workspace" as const, id: "one", device };
const legacyHome = async (home: string, corrupt = false) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    const documents = createExtensionStorageDBService(db.db).documents.open(historyReferenceName);
    const refs = createHistoryReferences(documents, "p");
    await refs.write(
      device,
      Array.from({ length: 1001 }, (_, i) => ({ type: "session", id: String(i) })),
    );
    await refs.set(ref);
    await refs.set({ ...ref, type: "session" });
    if (corrupt)
      await documents.transaction(historyReferenceOwner("p"), async ({ document }) => {
        document
          .getMap("references")
          .set(JSON.stringify(["workspace", "one"]), JSON.stringify({ ...ref, title: "private" }));
      });
  } finally {
    await db.close();
  }
  return { home, startedAt: 110, release: "0.53.0", deviceId: "device", projects: [] };
};

test("a released shared history document upgrades to separate typed device pointers, including after resume", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-pointers-"));
  try {
    const input = await legacyHome(home);
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const deletion = { kind: "workspace" as const, id: "one", projectId: "p", revision: 1, deleted: true };
      const signal = new AbortController().signal;
      for (const [id, accountId] of [
        ["different", device.ownerId],
        [device.id, "different"],
      ] as const) {
        const publish = historyReferenceWriter(manager.records, id, device.name);
        await expect(publish(deletion, { managerOrigin: "https://example.test", accountId }, signal)).rejects.toThrow(
          "another device or account",
        );
      }
      expect(await manager.core.history.reference("p", "workspace", "one")).toEqual(ref);
      expect(await manager.core.history.reference("p", "session", "one")).toEqual({ ...ref, type: "session" });
      expect(await manager.core.history.reference("p", "session", "1000")).toEqual({
        ...ref,
        type: "session",
        id: "1000",
      });
      expect(await manager.core.history.reference("p", "session", "absent")).toBeNull();
      expect(await manager.core.history.reference("p", "ticket", "one")).toBeNull();
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
test("a shared pointer containing private fields blocks conversion", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-bad-pointers-"));
  try {
    await expect(stageSqliteRecords(await legacyHome(home, true))).rejects.toThrow("history reference");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
