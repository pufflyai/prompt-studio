import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionTransportName } from "pst-api-contracts/extension-host";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createSyncSpace } from "pst-sync/encryption";
import { historyOwnerKey } from "../core-records/history/identity";
import { seenPrincipal, seenRecordId } from "../core-records/seen";
import { createAppRecordsServices } from "../records/service";
import { privateFile } from "../records/space-file";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { prepareSqliteRelayCutover, stageSqliteRecords } from "./preferences";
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

test.each([false, true])("private seen baselines retain their own relay membership, joined=%s", async (joined) => {
  const home = await mkdtemp(join(tmpdir(), "ps-seen-join-"));
  const reader = owner("one");
  const principal = seenPrincipal(reader);
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
        INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('p','example.tasks',true,1)`);
      if (joined)
        await db.pglite.query('INSERT INTO owners(project_id,extension_id,joined,"after") VALUES ($1,$2,true,2)', [
          "p",
          principal,
        ]);
      const storage = createExtensionStorageDBService(db.db);
      const { records } = await storage.open({ owner: { workbenchId: "p", extensionId: principal } });
      await records.commit({ operationId: "ack", edits: [{ recordId: id, set: { "/device": "7" } }] });
      await storage.flushStatistics();
    } finally {
      await db.close();
    }
    const keys = [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }];
    const space = await createSyncSpace({ projectId: "p", spaceOwner: null, keys });
    const personal = await createSyncSpace({ projectId: "p", spaceOwner: reader.accountId, keys });
    const project = { ...reader, workbenchId: "p", relayOrigin: "https://relay.example", space, personal };
    const options = { home, deviceId: "device", release: "0.53.0", startedAt: 113, projects: [project] };
    await prepareSqliteRelayCutover(options);
    expect((await prepareSqliteRelayCutover(options)).privateHistory).toEqual({ items: 1, pending: joined ? 1 : 0 });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(historyOwnerKey(reader)));
    try {
      expect(store.meta().legacy).toMatchObject({
        state: "converted",
        spaceOwner: reader.accountId,
        localOnlyKinds: joined ? ["core/preference"] : ["core/preference", "core/seen"],
        owners: joined ? [{ after: 2, skipped: false }] : [],
      });
      expect(store.get(`core:seen:${id}`)?.val).toEqual({ principal, revisions: { device: "7" } });
    } finally {
      store.close();
    }
    const document = await personal.documentId(extensionTransportName(principal, "record-stream-v2"));
    const receipt = createLegacyBridge(project, join(home, "state")).document(reader.accountId, document);
    await receipt.freeze();
    await receipt.complete(3);
    await expect(prepareSqliteRelayCutover(options)).rejects.toThrow("Legacy private receipt and cursor disagree");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
