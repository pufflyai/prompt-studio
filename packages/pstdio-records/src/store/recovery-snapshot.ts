import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, rmSync } from "node:fs";
import { copyFile, open } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { recoveryOwner } from "./local-recovery";
import type { Store } from "./store";

const syncPath = (path: string) => {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
const syncDirectory = (dir: string) => {
  if (process.platform !== "win32") syncPath(dir);
};

// The copy may have to outlive both a checkpoint and replacement of the
// live bytes. Clone on filesystems that support it, otherwise stream on disk.
const copyDocument = async (root: string, target: string, key: string) => {
  if (typeof key !== "string" || !/^([a-f0-9]{64})\.\d+$/.test(key))
    throw new Error("Invalid recovery document reference");
  const source = join(root, key);
  const destination = join(target, key);
  if (!lstatSync(source).isFile()) throw new Error("Invalid recovery document file");
  await copyFile(source, destination, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
  const file = await open(destination, "r+");
  try {
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      bytes += chunk.byteLength;
      hash.update(chunk);
    }
    if (`${hash.digest("hex")}.${bytes}` !== key) throw new Error("Recovery document failed verification");
    await file.sync();
  } finally {
    await file.close();
  }
};

const copyDocuments = async (db: Database, source: string, directory: string) => {
  const refs = db.query<{ key: string }, [string]>(`
    SELECT texts AS key FROM items WHERE typeof(texts)='text'
    UNION SELECT json_extract(expected,'$[0]') FROM staged WHERE owner=?
    UNION SELECT json_extract(save,'$.documentFile') FROM pending WHERE json_extract(save,'$.documentFile') IS NOT NULL
    UNION SELECT json_extract(detail,'$.save.documentFile') FROM outcomes WHERE json_extract(detail,'$.save.documentFile') IS NOT NULL`);
  for (const { key } of refs.iterate(recoveryOwner)) {
    if (!lstatSync(source).isDirectory()) throw new Error("Invalid document directory");
    await copyDocument(source, directory, key);
  }
  syncDirectory(directory);
};

const copyDatabase = async (source: string, path: string) => {
  const reader = new DatabaseSync(source, { readOnly: true });
  try {
    // Pin one committed WAL view for all backup steps while the app keeps writing.
    reader.exec("BEGIN");
    reader.prepare("SELECT v FROM meta WHERE k='meta'").get();
    await backup(reader, path);
  } finally {
    reader.close();
  }
};

/** Write one space in a fresh, unpublished staging directory owned by the caller. */
export const captureRecoverySnapshot = async (store: Store, directory: string, capturedAt: string) => {
  if (store.path === ":memory:" || !lstatSync(directory).isDirectory())
    throw new Error("Invalid recovery snapshot location");
  const path = join(directory, basename(store.path));
  const documents = `${path}.documents`;
  await store.durable();
  if (["-wal", "-shm", "-journal", ".documents"].some((suffix) => existsSync(path + suffix)))
    throw new Error("Recovery location already occupied");
  closeSync(openSync(path, "wx", 0o600));
  const release = store.idx.documents.holdCollection();
  let created = false;
  try {
    mkdirSync(documents, { mode: 0o700 });
    created = true;
    await copyDatabase(store.path, path);
    const db = new Database(path, { readwrite: true });
    try {
      db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA temp_store=FILE");
      const check = db.query<{ quick_check: string }, []>("PRAGMA quick_check").get();
      if (check?.quick_check !== "ok") throw new Error("Recovery database failed verification");
      await copyDocuments(db, `${store.path}.documents`, documents);
      db.query("INSERT INTO meta(k,v) VALUES ('recovery.capture',?),('recovery.source',?)").run(
        capturedAt,
        JSON.stringify([basename(dirname(store.path)), basename(store.path)]),
      );
    } finally {
      db.close();
    }
    syncPath(path);
    syncDirectory(directory);
    return path;
  } catch (error) {
    if (created) rmSync(documents, { recursive: true, force: true });
    for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(path + suffix, { force: true });
    throw error;
  } finally {
    release();
  }
};

// Inspect the saved metadata, never a later version of the live rows.
// Only declared text is external, so these references need no document reads.
export function* recoveryAssetValues(path: string, owner?: string) {
  const db = new Database(path, { readonly: true });
  try {
    const rows = db.query<{ owner: string; val: string }, [string | null]>(
      `SELECT owner,val FROM items WHERE vdel=0 AND (?1 IS NULL OR owner=?1) AND instr(val,'"$asset"')>0`,
    );
    for (const row of rows.iterate(owner ?? null)) yield { owner: row.owner, value: JSON.parse(row.val) as unknown };
  } finally {
    db.close();
  }
}

export const liveOwners = (db: Database) =>
  db
    .query<{ owner: string }, []>("SELECT DISTINCT owner FROM items WHERE vdel=0")
    .all()
    .map((row) => row.owner);

export const readRecoverySnapshot = (path: string, projectId: string) => {
  const db = new Database(path, { readonly: true });
  try {
    const row = db.query<{ v: string }, []>("SELECT v FROM meta WHERE k='recovery.capture'").get();
    if (!row) throw new Error("Missing recovery capture time");
    const source = db.query<{ v: string }, []>("SELECT v FROM meta WHERE k='recovery.source'").get();
    if (source?.v !== JSON.stringify([projectId, basename(path)]))
      throw new Error("Recovery snapshot belongs to another space");
    return { capturedAt: row.v, owners: liveOwners(db) };
  } finally {
    db.close();
  }
};
