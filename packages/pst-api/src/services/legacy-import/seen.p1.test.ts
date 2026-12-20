import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { historyOwnerKey } from "../core-records/history/identity";
import { seenPrincipal, seenRecordId } from "../core-records/seen";
import { createAppRecordsServices } from "../records/service";
import { privateFile } from "../records/space-file";
import { stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const owner = (server: string) => ({ managerOrigin: `https://manager.example/${server}`, accountId: "account" });
const head = (revision: string) => ({
  resource: { extensionId: "example.tasks", type: "ticket", id: "one", projectId: "p" },
  stamp: { lineage: "lineage", revision },
  provider: "provider",
});
const id = seenRecordId(head("1"), "provider");
test("seen revisions stay on this device or with their exact private reader, including unsent acknowledgments", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-seen-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
      );
      const storage = createExtensionStorageDBService(db.db);
      for (const [reader, revision] of [
        [undefined, "4"],
        ["one", "9"],
        ["two", "9007199254740997"],
      ] as const) {
        const extensionId = seenPrincipal(reader ? owner(reader) : undefined);
        if (reader === "two")
          await db.pglite.query('INSERT INTO owners(project_id,extension_id,joined,"after") VALUES ($1,$2,true,2)', [
            "p",
            extensionId,
          ]);
        const { records } = await storage.open({ owner: { workbenchId: "p", extensionId } });
        await records.commit({
          operationId: `seen-${reader}`,
          edits: [{ recordId: id, set: { "/device": revision } }],
        });
      }
      await storage.flushStatistics();
    } finally {
      await db.close();
    }
    const options = { home, deviceId: "device", release: "0.53.0", startedAt: 111, projects: [] };
    await stageSqliteRecords(options);
    await stageSqliteRecords(options);
    const staged = join(home, "upgrade/staged");
    const store = openPreferenceStage(staged, "p", privateFile(historyOwnerKey(owner("two"))));
    try {
      expect(store.pending().map((row) => row.save.id)).toEqual(["seen-two"]);
      expect(store.get(`core:seen:${id}`)?.val.revisions).toEqual({ device: "9007199254740997" });
    } finally {
      store.close();
    }
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const local = createSqliteCoreServices(connection.db);
    let active: { owner: ReturnType<typeof owner>; signal: AbortSignal } | undefined;
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot: join(home, "storage"),
      local,
      deviceId: "device",
      privateOwner: async () => active,
    });
    try {
      for (const [reader, revision] of [
        [undefined, "4"],
        ["one", "9"],
        ["two", "9007199254740997"],
      ] as const) {
        active = reader ? { owner: owner(reader), signal: new AbortController().signal } : undefined;
        const seen = await manager.core.seen.open({ projectId: "p", principal: seenPrincipal(active?.owner) });
        const heads = [head(revision), head(String(BigInt(revision) + 1n))];
        expect((await seen.query(heads)).map((row) => row.changedSinceSeen)).toEqual([false, true]);
      }
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
