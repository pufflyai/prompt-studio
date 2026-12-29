import type { Database } from "bun:sqlite";
import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { assetReferenceSchema } from "pst-api-contracts";
import { canonicalExtensionId, historicalExtensionId } from "pst-api-contracts/extension-host";
import { createDocumentFiles } from "../../services/extension-storage/document-files";
import { decodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { createRecoveryFiles, decompressRecoveryBytes } from "../../services/extension-storage/recovery-files";
import { retainedPageKey } from "../../services/extension-storage/retained-page-format";
import { createRetainedPages } from "../../services/extension-storage/retained-pages";
import { type RetainedRecord, validateRetainedRecord } from "../../services/extension-storage/retained-records";
import { attachFiles } from "../attach-files";
import { digest } from "./backup";
import { client } from "./driver";
import { migrateReceiptGraphs, verifyReceiptGraphs } from "./receipt-migration";
import { execute } from "./requests";

export type HomeStorage = {
  upload(root: string, project: string, id: string): string;
  version(root: string, owner: { workbenchId: string; extensionId: string }, sha256: string): string;
  extensionHash(directory: string): string;
};
type AssetStorage = Pick<HomeStorage, "version">;
type DocumentRow = {
  project_id: string;
  id: number;
  state_sha256: string;
  state_bytes: number;
  revision: number;
  folded_revision: number;
};
type Owner = { project_id: string; extension_id: string };
type RecoveryRow = Owner & { joined: number; hours: number; sha256: string; bytes: number };

// The database records the live set. Comparing directory inventories alone
// cannot detect a file already missing when the backup was taken.
export async function verifyReferences(
  db: Database,
  path: string,
  storage: AssetStorage,
  direction: "upgrade" | "rollback" = "rollback",
) {
  if (direction === "upgrade") await migrateReceiptGraphs(db, path);
  else await verifyReceiptGraphs(db, path);
  await verifyAssets(db, path, storage);
  const files = createDocumentFiles(`${path}-documents`);
  for (const row of db
    .query<DocumentRow, []>(`SELECT project_id,d.id,state_sha256,d.state_bytes,d.revision,folded_revision
 FROM documents d JOIN owners o ON d.owner_id=o.id`)
    .iterate()) {
    const head = await files.head(row.project_id, row.id, { sha256: row.state_sha256, bytes: row.state_bytes });
    if (head.revision !== row.revision || head.foldedRevision !== row.folded_revision)
      throw Error("Document head revision mismatch");
    await files.read(row.project_id, row.id, "state", head.snapshot);
    if (head.operations) await files.read(row.project_id, row.id, "operations", head.operations);
    for (const tail of head.updates) await files.read(row.project_id, row.id, "update", tail);
  }
  const copies = db.query<
    { project_id: string; document_id: number | null; sha256: string | null; bytes: number | null },
    []
  >(`
   SELECT o.project_id,p.document_id,p.baseline_sha256 AS sha256,p.baseline_bytes AS bytes
   FROM file_projections p JOIN owners o ON o.id=p.owner_id WHERE p.baseline_sha256 IS NOT NULL OR p.baseline_bytes IS NOT NULL
   UNION ALL SELECT o.project_id,p.document_id,p.pending_sha256,p.pending_bytes
   FROM file_projections p JOIN owners o ON o.id=p.owner_id WHERE p.pending_sha256 IS NOT NULL OR p.pending_bytes IS NOT NULL`);
  for (const copy of copies.iterate()) {
    if (copy.document_id === null || copy.sha256 === null || copy.bytes === null)
      throw Error("Incomplete document copy reference");
    await files.read(copy.project_id, copy.document_id, "copy", { sha256: copy.sha256, bytes: copy.bytes });
  }
  const recovery = createRecoveryFiles(`${path}-recovery`);
  for (const row of db
    .query<RecoveryRow, []>(
      "SELECT p.project_id,o.extension_id,o.joined,p.hours,p.sha256,p.bytes FROM recovery_point_owners p JOIN owners o ON o.id=p.owner_id",
    )
    .iterate()) {
    const saved = await recovery.read(row.project_id, row.hours, row);
    if (!row.joined) {
      const records: unknown = JSON.parse((await decompressRecoveryBytes(saved.records)).toString());
      if (!Array.isArray(records)) throw Error("Invalid recovery records");
      await requireAssets(storage, path, row, records);
    }
  }
}

type Upload = { id: string; project_id: string; storage_path: string; size_bytes: number; hash: string | null };

// Managed uploads use absolute paths. Never follow the source row to read or
// write bytes: it can still name the original installation.
export async function relocateHomeFiles(db: Database, stage: string, ready: string, storage: HomeStorage) {
  const releases = await relocateExtensions(db, stage, ready, storage);
  const update = db.query("UPDATE files SET storage_path=? WHERE id=?");
  const uploads = db.query<Upload, []>("SELECT id,project_id,storage_path,size_bytes,hash FROM files");
  for (const row of uploads.iterate()) {
    const relative = await verifiedUpload(row, stage, storage);
    update.run(join(ready, relative), row.id);
  }
  return releases;
}

async function verifiedUpload(row: Upload, stage: string, storage: HomeStorage) {
  if (!row.project_id || !row.id || !isAbsolute(row.storage_path)) throw Error("Invalid upload identity");
  const owned = join("pstdio.db-owned-files", row.id);
  const relative =
    /^[a-f0-9-]{36}$/i.test(row.id) && row.storage_path.endsWith(sep + owned)
      ? owned
      : storage.upload("storage", row.project_id, row.id);
  if (!row.storage_path.endsWith(sep + relative)) throw Error("Unsupported upload location");
  const staged = join(stage, relative);
  const stat = await lstat(staged);
  if (!stat.isFile() || stat.size !== Number(row.size_bytes) || (row.hash !== null && digest(staged) !== row.hash))
    throw Error("Upload content mismatch");
  return relative;
}

// Released file-owner admission can copy uploads. Point it at the private
// clone before any legacy code is permitted to read those bytes.
export async function prepareUploadPaths(legacy: PGlite, stage: string, storage: HomeStorage) {
  await legacy.transaction(async (tx) => {
    await tx.exec("DECLARE uploads CURSOR FOR SELECT id,project_id,storage_path,size_bytes,hash FROM files");
    for (;;) {
      const { rows } = await tx.query<Upload>("FETCH 64 FROM uploads");
      if (!rows.length) break;
      for (const row of rows) {
        const relative = await verifiedUpload(row, stage, storage);
        await tx.query("UPDATE files SET storage_path=$1 WHERE id=$2", [join(stage, relative), row.id]);
      }
    }
    await tx.exec("CLOSE uploads");
  });
}

// A pending envelope may hold an asset before the corresponding record
// exists. Ordered edits can store the digest as a single leaf change.
function referencedAssets(value: unknown, ordered: boolean) {
  const found = new Set<string>();
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (!item || typeof item !== "object") continue;
    const change = item as { path?: unknown; set?: unknown };
    if (
      ordered &&
      Array.isArray(change.path) &&
      change.path.at(-2) === "asset" &&
      change.path.at(-1) === "sha256" &&
      typeof change.set === "string" &&
      /^[a-f0-9]{64}$/.test(change.set)
    )
      found.add(change.set);
    if ("sha256" in item) {
      const asset = assetReferenceSchema.safeParse(item);
      if (asset.success) found.add(asset.data.sha256);
    }
    for (const child of Object.values(item)) if (typeof child === "object") stack.push(child);
  }
  return found;
}

// Match the runtime's renamed-owner lookup. Only absence can select the old
// location. An invalid current file must still fail integrity verification.
async function locateAsset(storage: AssetStorage, path: string, row: Owner, sha: string) {
  const version = (extensionId: string) =>
    storage.version(join(dirname(path), "storage"), { workbenchId: row.project_id, extensionId }, sha);
  let file = version(row.extension_id);
  const stat = await lstat(file).catch((error) => {
    const previous = historicalExtensionId(row.extension_id);
    if (error.code !== "ENOENT" || previous === row.extension_id) throw error;
    file = version(previous);
    return lstat(file);
  });
  return { file, stat };
}

async function requireAssets(storage: AssetStorage, path: string, row: Owner, value: unknown, ordered = false) {
  for (const sha of referencedAssets(value, ordered)) {
    const { file, stat } = await locateAsset(storage, path, row, sha);
    if (!stat.isFile() || digest(file) !== sha) throw Error("Referenced asset content mismatch");
  }
}

// Deleted records may keep their only canonical body in retained pages.
// A pending overlay may also hide a different confirmed asset in its base.
async function verifyLocalHistory(db: Database, path: string, storage: AssetStorage) {
  type History = Owner & { value: string | null; base: Uint8Array | null; retained: number };
  const rows = db.query<
    History,
    []
  >(`SELECT o.project_id,o.extension_id,r.value,r.base,json_extract(r.meta,'$.retained') AS retained
 FROM records r JOIN owners o ON o.id=r.owner_id WHERE NOT o.joined AND
 (r.base IS NOT NULL OR json_extract(r.meta,'$.retained')=1 OR instr(r.value,'sha256')>0)`);
  let outstanding = 0;
  for (const row of rows.iterate()) {
    if (row.value) await requireAssets(storage, path, row, JSON.parse(row.value));
    if (row.base) await requireAssets(storage, path, row, decodeOrderedJson(row.base));
    else if (row.retained === 1) outstanding++;
  }

  // Local tombstones outlive their SQL rows. Walk every reachable page once,
  // accounting for compact rows as we go without retaining every ID in memory.
  const roots = db.query<Owner & { id: number }, [string]>(`SELECT o.id,o.project_id,o.extension_id FROM owners o
    JOIN documents d ON d.owner_id=o.id WHERE NOT o.joined AND d.key=?`);
  const compact = db.query(`SELECT 1 FROM records WHERE owner_id=? AND record_id=?
    AND base IS NULL AND json_extract(meta,'$.retained')=1`);
  const reader = client({ local: db, send: (request) => execute(db, request) });
  attachFiles(reader.db, path);
  for (const row of roots.iterate(retainedPageKey("tombstones", ""))) {
    const owner = { workbenchId: row.project_id, extensionId: row.extension_id };
    await reader.db.transaction(async (tx) => {
      const pages = createRetainedPages<RetainedRecord>(tx, owner, "tombstones");
      for await (const { key, value } of pages.entries()) {
        const saved = await validateRetainedRecord(key, value);
        await requireAssets(storage, path, row, saved.record);
        if (outstanding && compact.get(row.id, key)) outstanding--;
      }
    });
  }
  if (outstanding) throw Error("Missing retained record");
}

type Asset = { project_id: string; extension_id: string; asset: string; required: number };
async function verifyPendingAssets(db: Database, path: string, storage: AssetStorage) {
  // A joined owner can have undownloaded remote bytes. A pending local
  // operation cannot rely on the relay to restore a missing version.
  const pending = db.query<
    { project_id: string; extension_id: string; envelope: Uint8Array | null; admission: Uint8Array | null },
    []
  >(`
    SELECT o.project_id,o.extension_id,p.envelope,p.admission FROM operations p JOIN owners o ON o.id=p.owner_id
    WHERE p.settled_epoch IS NULL AND (p.envelope IS NOT NULL OR p.admission IS NOT NULL)`);
  for (const row of pending.iterate()) {
    for (const payload of [row.envelope, row.admission]) {
      if (!payload) continue;
      await requireAssets(storage, path, row, decodeOrderedJson(payload), true);
    }
  }
}
async function verifyAssets(db: Database, path: string, storage: AssetStorage) {
  await verifyPendingAssets(db, path, storage);
  await verifyLocalHistory(db, path, storage);
  const versions = db.query<Asset, []>(`SELECT o.project_id,o.extension_id,r.asset,
 (NOT o.joined OR EXISTS(SELECT 1 FROM operations p,json_each(p.touches) t
 WHERE p.owner_id=r.owner_id AND p.envelope IS NOT NULL AND p.settled_epoch IS NULL AND t.value=r.record_id)) AS required
 FROM records r JOIN owners o ON o.id=r.owner_id
 WHERE r.asset IS NOT NULL AND json_type(r.asset)='object'
 AND NOT EXISTS(SELECT 1 FROM json_each(r.native_sources) s WHERE json_type(s.value,'$.asset') IS NOT NULL)`);
  for (const row of versions.iterate()) {
    const { sha256, byteLength } = JSON.parse(row.asset);
    if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(byteLength) || byteLength < 0)
      throw Error("Invalid asset reference");
    const bytes = await locateAsset(storage, path, row, sha256).catch((error) => {
      if (error.code !== "ENOENT" || row.required) throw error;
    });
    if (bytes && (!bytes.stat.isFile() || bytes.stat.size !== byteLength || digest(bytes.file) !== sha256))
      throw Error("Asset content mismatch");
  }
}

export type InstalledRelease = {
  source_path: string;
  source_ref: string | null;
  source_hash: string;
  extension_id: string;
  version: string | null;
};

// Only rebind installations shipped inside this home. Never resolve a
// missing package through the original installation or an external checkout.
async function relocateExtensions(db: Database, stage: string, ready: string, storage: HomeStorage) {
  type Source = InstalledRelease & { id: string; source_kind: string };
  const sources = db.query<Source, []>(
    "SELECT id,extension_id,source_path,source_hash,source_kind,source_ref,version FROM extensions",
  );
  const releases = [];
  const update = db.query("UPDATE extensions SET source_path=? WHERE id=?");
  for (const row of sources.all()) {
    const name = basename(row.source_path);
    const relative = join("extensions", name);
    if (
      !isAbsolute(row.source_path) ||
      !name ||
      name === "." ||
      name === ".." ||
      !row.source_path.endsWith(sep + relative)
    )
      throw Error("Backup requires an external extension installation");
    const manifest = JSON.parse(await readFile(join(stage, relative, "package.json"), "utf8"));
    if (
      !manifest.publisher ||
      !manifest.name ||
      canonicalExtensionId(`${manifest.publisher}.${manifest.name}`) !== canonicalExtensionId(row.extension_id)
    )
      throw Error("Extension package does not match the backup");
    // A relocated home cannot use the old absolute-path revision cache. Do not
    // adopt an edited working tree in place of its last accepted source.
    if (!row.source_hash || storage.extensionHash(join(stage, relative)) !== row.source_hash)
      throw Error("Extension contents differ from the installed revision");
    const destination = join(ready, relative);
    if (row.source_kind === "registry") releases.push({ source: row, destination });
    update.run(destination, row.id);
  }
  return releases;
}
