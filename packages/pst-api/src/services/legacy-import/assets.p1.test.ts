import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resourceActivityOwnerId } from "pst-api-contracts";
import { createAssetTransfersDBService, createDb } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import { createSyncSpace } from "pst-sync/encryption";
import { prepareOrderedOperation } from "pst-sync/records";
import { publishedExtensionsId } from "pst-sync-contracts";
import { openStore } from "pstdio-records";
import { createAssetTransferService } from "../asset-transfer-service";
import { createAppRecordsServices } from "../records/service";
import { convertSqliteHome, stageSqliteRecords } from "./preferences";

const oldOwner = { workbenchId: "p", extensionId: "pstdio.pstdio-notes" };
const owner = { projectId: "p", ownerId: "pstdio.notes" };
const reference = (bytes: Buffer) => ({
  sha256: createHash("sha256").update(bytes).digest("hex"),
  byteLength: bytes.length,
  mediaType: "application/octet-stream",
});
const body = Buffer.alloc(1_500_000, 42);
const asset = reference(body);
const next = reference(Buffer.from("abcdef"));
const seed = async (home: string, saved = asset) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO owners(project_id,extension_id) VALUES('p','pstdio.notes');
    `);
    await db.pglite.query(
      `INSERT INTO records(owner_id,record_id,deleted,value,asset,record_lifetime,revision,meta)
      SELECT id,'file',false,'{"name":"bytes"}',$1,'initial','rev',
      '{"order":[],"stamps":[],"body":{"keys":["value","asset"],"extra":{},"nativeLifetimes":{}}}'
      FROM owners WHERE extension_id='pstdio.notes'`,
      [JSON.stringify(saved)],
    );
    await db.pglite.query(
      `INSERT INTO asset_transfers(owner_id,operation_id,expected,created_at,cancelled_at)
      SELECT id, op, $1,now(),CASE WHEN op='cancel' THEN now() END FROM owners CROSS JOIN (VALUES('partial'),('cancel')) AS t(op)
      WHERE extension_id='pstdio.notes'`,
      [JSON.stringify(next)],
    );
  } finally {
    await db.close();
  }
  const files = createAssetBytesStorage(join(home, "storage"));
  await files.append(oldOwner, "published", 0, new Blob([body]).stream());
  await files.publish(oldOwner, "published", asset);
  await files.append(oldOwner, "partial", 0, new Blob(["abc"]).stream());
};
test("SQLite retains immutable asset bytes, indexed references and resumable uploads across a historical owner rename", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-files-"));
  try {
    await seed(home);
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] };
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const store = openStore({ path: join(staged, "records/p/project.db"), schema: {} });
    try {
      expect(store.hasReference(`sha256:${asset.sha256}`)).toBe(true);
      expect(store.get("pstdio.notes:file")?.val).toEqual({ name: "bytes", $asset: asset });
      expect(store.staged(owner.ownerId, "cancel")?.cancelled).toBeGreaterThan(0);
    } finally {
      store.close();
    }
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot: join(home, "storage"),
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const transfers = manager.records.forAssetTransfers(owner);
      expect(await new Response(await transfers.read(asset)).bytes()).toEqual(new Uint8Array(body));
      expect(await transfers.get("partial")).toMatchObject({ status: "staging", uploadedByteLength: 3 });
      await transfers.append("partial", 3, new Blob(["def"]).stream());
      expect(await transfers.complete("partial")).toMatchObject({ status: "complete", asset: next });
      expect(await transfers.get("cancel")).toMatchObject({ status: "cancelled" });
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a present file whose length conflicts with its legacy reference stops staging", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-files-damaged-"));
  try {
    await seed(home, { ...asset, byteLength: asset.byteLength + 1 });
    await expect(
      stageSqliteRecords({ home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] }),
    ).rejects.toThrow("Asset integrity mismatch");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an unsent attachment removal keeps the original file in the confirmed base", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-files-pending-"));
  try {
    await seed(home);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      const base = {
        recordId: "file",
        lifetime: "initial",
        deleted: false,
        value: { value: { name: "bytes" }, asset },
        stamps: {},
      };
      const operation = await prepareOrderedOperation(
        { operationId: "remove", edits: [{ recordId: "file", changes: [{ path: ["asset"], set: null }] }] },
        new Map([["file", base]]),
      );
      await db.pglite.exec("UPDATE owners SET joined=true WHERE extension_id='pstdio.notes'");
      await db.pglite.query("UPDATE records SET asset=null,base=$1 WHERE record_id='file'", [
        Buffer.from(JSON.stringify(base)),
      ]);
      await db.pglite.query(
        `INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
      SELECT id,'remove',$1,$2 FROM owners WHERE extension_id='pstdio.notes'`,
        [operation.fingerprint, Buffer.from(JSON.stringify(operation))],
      );
    } finally {
      await db.close();
    }
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const project = {
      relayOrigin: "https://relay.example",
      managerOrigin: "https://manager.example",
      accountId: "account",
      workbenchId: "p",
      space,
    };
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [project] };
    await stageSqliteRecords(input);
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      expect(store.get("pstdio.notes:file")?.val).toEqual({ name: "bytes" });
      expect(store.get("pstdio.notes:file")?.canon).toEqual({ name: "bytes", $asset: asset });
      expect(store.pending()[0]?.save.changes[0]?.unset).toEqual(["/$asset"]);
      const partial = store.staged(owner.ownerId, "partial")!;
      store.commit({ stagedAdd: [{ ...partial, cancelled: 1000 }] });
    } finally {
      store.close();
    }
    await expect(stageSqliteRecords(input)).rejects.toThrow("Staged transfer verification");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("core uploads resume after conversion without modifying legacy transfer bytes", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-core-transfers-"));
  const storageRoot = join(home, "storage");
  const bytes = createAssetBytesStorage(storageRoot);
  const publication = { workbenchId: "p", extensionId: publishedExtensionsId };
  const activity = { workbenchId: "p", extensionId: resourceActivityOwnerId };
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
      );
      const legacy = createAssetTransferService({ transfers: createAssetTransfersDBService(db.db), bytes });
      await legacy.begin(publication, "package", next);
      await legacy.append(publication, "package", 0, new Blob(["abc"]).stream());
      await legacy.begin(activity, "attachment", asset);
    } finally {
      await db.close();
    }

    const input = { home, startedAt: 130, release: "0.53.0", deviceId: "device", projects: [] };
    await stageSqliteRecords(input);
    await convertSqliteHome(input);
    const connection = openSqliteDatabase({ home, experimental: true });
    const manager = createAppRecordsServices({
      home,
      storageRoot,
      local: createSqliteCoreServices(connection.db),
      deviceId: input.deviceId,
    });
    try {
      const uploads = manager.records.forAssetTransfers({ projectId: "p", ownerId: "core" });
      expect(await uploads.get("attachment")).toMatchObject({ status: "staging", uploadedByteLength: 0 });
      expect(await uploads.get("package")).toMatchObject({ status: "staging", uploadedByteLength: 3 });
      await uploads.append("package", 3, new Blob(["def"]).stream());
      expect(await uploads.complete("package")).toMatchObject({ status: "complete", asset: next });
      expect(await new Response(await uploads.read(next)).text()).toBe("abcdef");
      expect(await bytes.progress(publication, "package")).toBe(3);
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
