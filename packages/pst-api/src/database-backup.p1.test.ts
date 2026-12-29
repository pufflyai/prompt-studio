import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb as openWorker, sql } from "pst-db";
import {
  createLegacyDb as createDb,
  createInstalledDb,
  retryPendingEdit as retry,
  retryLegacy,
  seedClosedHome as seed,
} from "pst-db-migration/tools";
import { hashExtensionSource } from "pst-extensions/authoring";
import { assetBytePaths, createFilesStorageService, readableFilePath, resolveFileStoragePath } from "pst-storage";
import { migrateBackup } from "./database-backup";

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
      await before.pglite.exec(`
        INSERT INTO operations(owner_id,operation_id,fingerprint,receipt,receipt_indexed)
        SELECT id,op,'fp','{"remote":{"state":"accepted","admissionFingerprint":"a","indexed":false}}',false
        FROM owners CROSS JOIN (VALUES ('receipt-1'),('receipt-2')) AS pending(op) WHERE extension_id='example.records'
      `);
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
      expect(await connection.db.all(sql`SELECT source_path FROM extensions`)).toEqual([
        { source_path: join(next, "extensions", "example") },
      ]);
      const upload = await connection.db.get<{ storage_path: string }>(
        sql`SELECT storage_path FROM files WHERE id='upload'`,
      );
      expect(upload.storage_path).toBe(resolveFileStoragePath(join(next, "storage"), "p", "upload"));
      const updated = Buffer.from("edited");
      uploads.writeFileAtPath(upload.storage_path, updated);
      await connection.db.run(sql`UPDATE files SET hash=${uploads.computeHash(updated)} WHERE id='upload'`);
      expect(await readFile(original, "utf8")).toBe("source");
      expect(await readFile(readable, "utf8")).toBe("source");
      expect(await readFile(await readableFilePath(upload.storage_path, "saved.txt"), "utf8")).toBe("edited");
      // Only the receipt is authoritative on SQLite. An update here must rebuild
      // the old derived flag from the current facts when travelling back.
      await connection.db.run(sql`UPDATE operations SET receipt=json_set(receipt,'$.remote.indexed',json('true'))
        WHERE operation_id='receipt-1'`);
      await connection.db.run(sql`UPDATE projects SET name='After'`);
      await connection.db.run(sql`INSERT INTO owners(project_id,extension_id) VALUES('p','example.new')`);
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
      await retryLegacy(restored.db);
      const receipt = await restored.pglite.query(
        "SELECT receipt_indexed, receipt->'remote'->'indexed' AS indexed FROM operations WHERE operation_id LIKE 'receipt-%' ORDER BY operation_id",
      );
      expect(receipt.rows).toEqual([
        { receipt_indexed: true, indexed: true },
        { receipt_indexed: false, indexed: false },
      ]);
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
    await (await openWorker({ path })).close();
    const db = new Database(path);
    try {
      {
        const sqlite = db;
        sqlite.run(
          "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z')",
        );
        sqlite.run("INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')");
        sqlite.run(
          "INSERT INTO documents(owner_id,key,kind,state_sha256,state_bytes) SELECT id,'broken','local',?,100 FROM owners",
          ["a".repeat(64)],
        );
      }
    } finally {
      db.close();
    }
    const output = join(root, "missing");
    await rejects(migrateBackup("rollback", source, output), /missing|document|ENOENT/i);
    await rejects(stat(join(output, "ready")), /ENOENT/);
    await (await openWorker({ path })).close();
    const assets = new Database(path);
    try {
      {
        const sqlite = assets;
        sqlite.run("DELETE FROM documents");
        sqlite.run(
          "INSERT INTO records(owner_id,record_id,deleted,revision,asset) SELECT id,'example',false,'r',? FROM owners",
          [JSON.stringify({ sha256: "b".repeat(64), byteLength: 4, mediaType: "text/plain" })],
        );
      }
    } finally {
      assets.close();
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

test("rollback of a closed installed upgrade carries subsequent SQLite edits back to PGlite", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-installed-reverse-"));
  try {
    const path = join(root, "home", "pstdio.db");
    await mkdir(join(root, "home"));
    await seed(path);
    const upgraded = await createInstalledDb({ path });
    try {
      await retry(upgraded.db);
      await upgraded.db.run(sql`UPDATE projects SET name='After switch' WHERE id='p'`);
    } finally {
      await upgraded.close();
    }
    const ready = await migrateBackup("rollback", join(root, "home"), join(root, "reversed"));
    const prior = await createDb({ path: join(ready, "pstdio.db") });
    try {
      expect((await prior.pglite.query("SELECT name FROM projects WHERE id='p'")).rows).toEqual([
        { name: "After switch" },
      ]);
      await retryLegacy(prior.db);
    } finally {
      await prior.close();
    }
    const again = await createInstalledDb({ path: join(ready, "pstdio.db") });
    try {
      expect(await again.db.all(sql`SELECT name FROM projects WHERE id='p'`)).toEqual([{ name: "After switch" }]);
      await retry(again.db);
    } finally {
      await again.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

test("backup verification follows renamed asset owners only when current bytes are absent", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-rename-"));
  const home = join(root, "home");
  const path = join(home, "pstdio.db");
  try {
    await (await openWorker({ path })).close();
    const data = Buffer.from("preserved");
    const sha256 = createHash("sha256").update(data).digest("hex");
    const db = new Database(path);
    try {
      db.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z');INSERT INTO owners(project_id,extension_id) VALUES('p','pstdio.notes')",
      );
      db.run(
        "INSERT INTO records(owner_id,record_id,deleted,revision,asset) SELECT id,'example',false,'r',? FROM owners",
        [JSON.stringify({ sha256, byteLength: data.length, mediaType: "text/plain" })],
      );
    } finally {
      db.close();
    }
    const put = async (extensionId: string, bytes: Buffer) => {
      const paths = assetBytePaths(join(home, "storage"), { workbenchId: "p", extensionId });
      await mkdir(paths.versions, { recursive: true });
      await writeFile(paths.version(sha256), bytes);
    };
    await put("pstdio.pstdio-notes", data);
    const ready = await migrateBackup("rollback", home, join(root, "reverse"));
    expect(
      await readFile(
        assetBytePaths(join(ready, "storage"), { workbenchId: "p", extensionId: "pstdio.pstdio-notes" }).version(
          sha256,
        ),
      ),
    ).toEqual(data);
    await put("pstdio.notes", Buffer.alloc(data.length));
    await rejects(migrateBackup("rollback", home, join(root, "bad")), /asset content mismatch/i);
    await rejects(stat(join(root, "bad", "ready")), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

test.each([
  "envelope",
  "admission",
] as const)("offline rollback refuses missing unpublished asset bytes in %s", async (column) => {
  const root = await mkdtemp(join(tmpdir(), "asset-root-"));
  try {
    const path = join(root, "home", "pstdio.db");
    await (await openWorker({ path })).close();
    const { prepareOrderedOperation } = await import("pst-sync/records");
    const asset = { sha256: "1".repeat(64), byteLength: 4, mediaType: "text/plain" };
    const operation = await prepareOrderedOperation(
      { operationId: "queued", edits: [{ recordId: "r", replace: { asset } }] },
      new Map(),
    );
    const payload = column === "envelope" ? operation : { epoch: "e", operation, dependencies: [] };
    const db = new Database(path);
    try {
      db.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z');INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')",
      );
      db.run(
        `INSERT INTO operations(owner_id,operation_id,fingerprint,${column}) SELECT id,'queued','fp',? FROM owners`,
        [Buffer.from(JSON.stringify(payload))],
      );
    } finally {
      db.close();
    }
    await rejects(migrateBackup("rollback", join(root, "home"), join(root, "reverse")), /asset|ENOENT/i);
    await rejects(stat(join(root, "reverse", "ready")), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

test.each(["baseline", "pending"] as const)("rollback refuses an incomplete %s document copy", async (column) => {
  const root = await mkdtemp(join(tmpdir(), "projection-copy-"));
  try {
    const path = join(root, "home", "pstdio.db");
    await (await openWorker({ path })).close();
    const db = new Database(path);
    try {
      db.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z');INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')",
      );
      db.run(
        `INSERT INTO file_projections(owner_id,root,path,${column}_sha256,${column}_bytes) SELECT id,'example','example.txt',?,10 FROM owners`,
        ["f".repeat(64)],
      );
    } finally {
      db.close();
    }
    await rejects(migrateBackup("rollback", join(root, "home"), join(root, "reverse")), /Incomplete document copy/);
    await rejects(stat(join(root, "reverse", "ready")), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
