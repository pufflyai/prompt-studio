import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { hashExtensionSource } from "pst-extensions/authoring";
import { createFilesStorageService, readableFilePath, resolveFileStoragePath } from "pst-storage";
import { createDocumentStorageDBService } from "../../services/extension-storage/document-storage";
import { createDb, type DbClient } from "../connection.pglite";
import { openPglite } from "../open-pglite";
import { pgliteIdentity } from "../pglite-identity";
import { acquirePgliteLock } from "../pglite-lock";
import { sqliteRead } from "./driver";
import { migrateBackup } from "./migrate-backup";
import { createSqliteDb } from "./open";
import { createDb as openWorker } from "./remote";
import { initialize } from "./schema";
import { copySnapshot } from "./snapshot";

// All paths are private and generated here. No input path, installed home
// or upgrade hook. Changing the application default would bypass this test.
const owner = { workbenchId: "p", extensionId: "example.records" };
const unsent = {
  operationId: "unsent",
  edits: [
    { recordId: "r", replace: { title: "pending" } },
    { recordId: "x\\y", replace: { title: "escaped" } },
  ],
};
async function retry(db: DbClient) {
  const service = createDocumentStorageDBService(db);
  const records = service.open({ owner }).records;
  const before = await records.read("r");
  await records.commit(unsent);
  expect(await records.read("r")).toEqual(before);
  expect(before.value).toEqual({ title: "pending" });
  expect((await records.read("x\\y")).value).toEqual({ title: "escaped" });
  expect(await records.outcome("unsent")).toMatchObject({ state: "saved-locally" });
  await service.flushStatistics();
}

async function seed(path: string) {
  const source = await createDb({ path });
  try {
    await source.pglite.exec(`
 INSERT INTO projects(id,name,shorthand,created_at,updated_at)
 VALUES ('p','Before','P','2026-01-02T03:04:05.123456+01:00',now());
 INSERT INTO owners(project_id,extension_id,joined,epoch) VALUES('p','example.records',true,'remote');
 INSERT INTO resource_numbers(project_id,shorthand,resource_id,extension_id,kind,prefix,value,current)
 VALUES('p','P-42','r','example.records','task','P',42,true);
 INSERT INTO history_rows(owner_id,device_id,kind,record_id,value)
 SELECT id,'laptop','sessions','s','{"title":"keep"}' FROM owners WHERE extension_id='example.records';
 INSERT INTO records(owner_id,record_id,deleted,value,revision)
 SELECT o.id,'row-'||i,false,to_jsonb('123'::text),'revision' FROM owners o CROSS JOIN generate_series(1,151) i WHERE extension_id='example.records';
 SELECT setval('owners_id_seq',501,false);`);
    const service = createDocumentStorageDBService(source.db);
    const records = service.open({ owner }).records;
    await records.commit(unsent);
    await service.flushStatistics();
    const row = (
      await source.pglite.query<{ envelope: Uint8Array }>(
        "SELECT envelope FROM operations WHERE operation_id='unsent' AND settled_epoch IS NULL",
      )
    ).rows[0]!;
    return Buffer.from(row.envelope);
  } finally {
    await source.close();
  }
}

async function generatedSwitch(root: string) {
  const source = join(root, "source");
  const backup = join(root, "backup");
  const restored = join(root, "restored");
  const active = source;
  const dbPath = (dir: string) => join(dir, "pstdio.db");
  await mkdir(source);
  const envelope = await seed(dbPath(source));
  const unlock = acquirePgliteLock(dbPath(source));
  try {
    await cp(source, backup, { recursive: true, filter: (path) => !path.startsWith(`${dbPath(source)}.lock`) });
  } finally {
    unlock();
  }
  await cp(backup, restored, { recursive: true });
  const sourceCopy = await openPglite(dbPath(restored), pgliteIdentity);
  const draft = join(root, "staging");
  try {
    await sourceCopy.waitReady;
    await cp(backup, draft, { recursive: true, filter: (file) => file !== dbPath(backup) });
    const target = new Database(dbPath(draft), { strict: true, create: true, readwrite: true });
    try {
      target.exec("PRAGMA foreign_keys=ON");
      initialize(target);
      const pages = target.query("PRAGMA page_count").values()[0]![0];
      target.exec(`PRAGMA max_page_count=${pages}`);
      await expect(copySnapshot(sourceCopy, target)).rejects.toThrow("full");
      expect(target.query("SELECT count(*) FROM projects").values()).toEqual([[0]]);
      target.exec("PRAGMA max_page_count=100000");
      await copySnapshot(sourceCopy, target);
      await expect(copySnapshot(sourceCopy, target)).rejects.toThrow("empty");
    } finally {
      target.close();
    }
  } finally {
    await sourceCopy.close();
  }
  // An interrupted process has retired the source but has not selected the
  // new directory. No process opens the vacant slot as a fresh application.
  const interrupted = Bun.spawnSync(
    [process.execPath, "--no-env-file", "-e", 'require("node:fs").renameSync("source","retained");process.exit(41)'],
    { cwd: root },
  );
  expect(interrupted.exitCode).toBe(41);
  await expect(stat(active)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await stat(dbPath(join(root, "retained")))).isDirectory()).toBe(true);
  const staged = createSqliteDb({ path: dbPath(draft) });
  try {
    await sqliteRead(staged.db, (db) => {
      expect(db.query("PRAGMA integrity_check").values()).toEqual([["ok"]]);
      expect(db.query("PRAGMA foreign_key_check").values()).toEqual([]);
      expect(db.query("SELECT count(*) FROM operations").values()).toEqual([[1]]);
    });
  } finally {
    await staged.close();
  }
  await rename(draft, active);
  const app = createSqliteDb({ path: dbPath(active) });
  try {
    await retry(app.db);
    await sqliteRead(app.db, (db) => {
      expect(db.query("SELECT name,created_at FROM projects").values()).toEqual([
        ["Before", "2026-01-02T02:04:05.123456Z"],
      ]);
      expect(
        db.query("SELECT count(*) FROM records WHERE json_type(value)='text' AND record_id LIKE 'row-%'").values(),
      ).toEqual([[151]]);
      expect(db.query("SELECT shorthand FROM resource_numbers").values()).toEqual([["P-42"]]);
      expect(db.query("SELECT device_id,json_extract(value,'$.title') FROM history_rows").values()).toEqual([
        ["laptop", "keep"],
      ]);
      expect(db.query("SELECT envelope,touches FROM operations").values()).toEqual([
        [envelope, JSON.stringify(["r", "x\\y"])],
      ]);
      expect(
        db.query("INSERT INTO owners(project_id,extension_id) VALUES('p','example.new') RETURNING id").values(),
      ).toEqual([[501]]);
      db.exec("UPDATE projects SET name='After'");
    });
  } finally {
    await app.close();
  }
  await rename(active, join(root, "post-switch"));
  const rollback = active;
  await cp(backup, rollback, { recursive: true });
  const original = await createDb({ path: dbPath(rollback) });
  try {
    await retry(original.db);
    expect((await original.pglite.query("SELECT encode(envelope,'hex') AS pending FROM operations")).rows).toEqual([
      { pending: envelope.toString("hex") },
    ]);
    expect((await original.pglite.query("SELECT name FROM projects")).rows).toEqual([{ name: "Before" }]);
    expect((await original.pglite.query("SELECT count(*)::int AS n FROM owners")).rows).toEqual([{ n: 1 }]);
  } finally {
    await original.close();
  }
  const retained = createSqliteDb({ path: dbPath(join(root, "post-switch")) });
  try {
    await sqliteRead(retained.db, (db) => {
      expect(db.query("SELECT name FROM projects").values()).toEqual([["After"]]);
      expect(db.query("SELECT id FROM owners WHERE extension_id='example.new'").values()).toEqual([[501]]);
      expect(db.query("SELECT count(*) FROM operations").values()).toEqual([[1]]);
    });
  } finally {
    await retained.close();
  }
}

test("a full SQLite stage can retry from a closed generated backup and roll back independently", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-closed-"));
  try {
    await generatedSwitch(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

test("offline upgrade and reverse migration preserve files, unsent work, and later edits", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-offline-"));
  try {
    const source = join(root, "backup");
    const file = (home: string) => join(home, "pstdio.db");
    await mkdir(source);
    await seed(file(source));
    const uploads = createFilesStorageService(join(source, "storage"));
    const data = Buffer.from("source");
    const original = uploads.writeFile("p", "upload", data);
    const readable = await readableFilePath(original, "saved.txt");
    const installation = join(source, "extensions", "example");
    await mkdir(installation, { recursive: true });
    await writeFile(join(installation, "package.json"), JSON.stringify({ name: "records", publisher: "example" }));
    const before = await createDb({ path: file(source) });
    try {
      await before.pglite.query(
        "INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,source_hash,created_at,updated_at) VALUES ('s','example','example.records','Records','local_path',$1,$2,now(),now())",
        [installation, hashExtensionSource(installation)],
      );
      await before.pglite.query(
        "INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at) VALUES ('upload','p','saved.txt','text',$1,$2,$3,now(),now())",
        [original, data.length, uploads.computeHash(data)],
      );
    } finally {
      await before.close();
    }
    await writeFile(join(source, "local-file"), "original");
    const out = join(root, "migration");
    const next = await migrateBackup("upgrade", source, out);
    await rejects(migrateBackup("upgrade", source, out), /EEXIST/);
    const connection = await openWorker({ path: file(next) });
    try {
      await retry(connection.db);
      expect((await connection.db.execute(sql`SELECT source_path FROM extensions`)).rows).toEqual([
        { source_path: join(next, "extensions", "example") },
      ]);
      const upload = (
        await connection.db.execute<{ storage_path: string }>(sql`SELECT storage_path FROM files WHERE id='upload'`)
      ).rows[0]!;
      expect(upload.storage_path).toBe(resolveFileStoragePath(join(next, "storage"), "p", "upload"));
      const updated = Buffer.from("edited");
      uploads.writeFileAtPath(upload.storage_path, updated);
      await connection.db.execute(sql`UPDATE files SET hash=${uploads.computeHash(updated)} WHERE id='upload'`);
      expect(await readFile(original, "utf8")).toBe("source");
      expect(await readFile(readable, "utf8")).toBe("source");
      expect(await readFile(await readableFilePath(upload.storage_path, "saved.txt"), "utf8")).toBe("edited");
      await connection.db.execute(sql`UPDATE projects SET name='After'`);
      await connection.db.execute(sql`INSERT INTO owners(project_id,extension_id) VALUES('p','example.new')`);
      await rejects(migrateBackup("rollback", next, join(root, "active")), /Close/);
    } finally {
      await connection.close();
    }
    await writeFile(join(next, "local-file"), "updated");
    const manifest = join(next, "extensions", "example", "package.json");
    const reviewed = await readFile(manifest);
    await writeFile(manifest, Buffer.concat([reviewed, Buffer.from(" ")]));
    await rejects(migrateBackup("rollback", next, join(root, "unreviewed")), /installed revision/);
    await writeFile(manifest, reviewed);
    const legacy = await migrateBackup("rollback", next, join(root, "rollback"));
    expect(await readFile(join(source, "local-file"), "utf8")).toBe("original");
    expect(await readFile(join(legacy, "local-file"), "utf8")).toBe("updated");
    const restored = await createDb({ path: file(legacy) });
    try {
      await retry(restored.db);
      expect((await restored.pglite.query("SELECT source_path FROM extensions")).rows).toEqual([
        { source_path: join(legacy, "extensions", "example") },
      ]);
      const path = (
        await restored.pglite.query<{ storage_path: string }>("SELECT storage_path FROM files WHERE id='upload'")
      ).rows[0]!.storage_path;
      expect(path).toBe(resolveFileStoragePath(join(legacy, "storage"), "p", "upload"));
      expect(await readFile(path, "utf8")).toBe("edited");
      expect((await restored.pglite.query("SELECT name FROM projects")).rows).toEqual([{ name: "After" }]);
      expect(
        (
          await restored.pglite.query(
            "INSERT INTO owners(project_id,extension_id) VALUES('p','example.after') RETURNING id",
          )
        ).rows,
      ).toEqual([{ id: 502 }]);
    } finally {
      await restored.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

test("neither missing external data nor uncheckpointed WAL can publish a rollback", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-broken-"));
  try {
    const source = join(root, "source");
    const path = join(source, "pstdio.db");
    const db = createSqliteDb({ path });
    try {
      await sqliteRead(db.db, (sqlite) => {
        sqlite.run(
          "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z')",
        );
        sqlite.run("INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')");
        sqlite.run(
          "INSERT INTO documents(owner_id,key,kind,state_sha256,state_bytes) SELECT id,'broken','local',?,100 FROM owners",
          ["a".repeat(64)],
        );
      });
    } finally {
      await db.close();
    }
    const output = join(root, "missing");
    await rejects(migrateBackup("rollback", source, output), /missing|document|ENOENT/i);
    await rejects(stat(join(output, "ready")), /ENOENT/);
    const assets = createSqliteDb({ path });
    try {
      await sqliteRead(assets.db, (sqlite) => {
        sqlite.run("DELETE FROM documents");
        sqlite.run(
          "INSERT INTO records(owner_id,record_id,deleted,revision,asset) SELECT id,'example',false,'r',? FROM owners",
          [JSON.stringify({ sha256: "b".repeat(64), byteLength: 4, mediaType: "text/plain" })],
        );
      });
    } finally {
      await assets.close();
    }
    const incomplete = join(root, "no-asset");
    await rejects(migrateBackup("rollback", source, incomplete), /ENOENT/);
    await rejects(stat(join(incomplete, "ready")), /ENOENT/);
    await writeFile(`${path}-wal`, "truncated");
    await rejects(migrateBackup("rollback", source, join(root, "bad-wal")), /checkpointed backup/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
