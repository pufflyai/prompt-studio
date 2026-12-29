import type { Database } from "bun:sqlite";
import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { assetReferenceSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { createDocumentFiles } from "../../services/extension-storage/document-files";
import { decodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { createRecoveryFiles } from "../../services/extension-storage/recovery-files";
import { digest } from "./backup";

export type HomeStorage = {
  upload(root: string, project: string, id: string): string;
  version(root: string, owner: { workbenchId: string; extensionId: string }, sha256: string): string;
  extensionHash(directory: string): string;
};
type DocumentRow = {
  project_id: string;
  id: number;
  state_sha256: string;
  state_bytes: number;
  revision: number;
  folded_revision: number;
};
type RecoveryRow = { project_id: string; hours: number; sha256: string; bytes: number };

// The database records the live set. Comparing directory inventories alone
// cannot detect a file already missing when the backup was taken.
export async function verifyReferences(db: Database, path: string, storage: HomeStorage) {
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
    .query<RecoveryRow, []>("SELECT project_id,hours,sha256,bytes FROM recovery_point_owners")
    .iterate()) {
    await recovery.read(row.project_id, row.hours, row);
  }
}

type Upload = { id: string; project_id: string; storage_path: string; size_bytes: number; hash: string | null };

// Managed uploads use absolute paths. Never follow the source row to read or
// write bytes: it can still name the original installation.
export async function relocateHomeFiles(db: Database, stage: string, ready: string, storage: HomeStorage) {
  await relocateExtensions(db, stage, ready, storage);
  const update = db.query("UPDATE files SET storage_path=? WHERE id=?");
  const uploads = db.query<Upload, []>("SELECT id,project_id,storage_path,size_bytes,hash FROM files");
  for (const row of uploads.iterate()) {
    const relative = await verifiedUpload(row, stage, storage);
    update.run(join(ready, relative), row.id);
  }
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
  if (
    !stat.isFile() ||
    stat.size !== Number(row.size_bytes) ||
    (row.hash !== null && (await digest(staged)) !== row.hash)
  )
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
function pendingAssets(value: unknown) {
  const found = new Set<string>();
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (!item || typeof item !== "object") continue;
    const change = item as { path?: unknown; set?: unknown };
    if (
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

type Asset = { project_id: string; extension_id: string; asset: string; required: number };
async function verifyPendingAssets(db: Database, path: string, storage: HomeStorage) {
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
      for (const sha of pendingAssets(decodeOrderedJson(payload))) {
        const file = storage.version(
          join(dirname(path), "storage"),
          { workbenchId: row.project_id, extensionId: row.extension_id },
          sha,
        );
        if (!(await lstat(file)).isFile() || (await digest(file)) !== sha)
          throw Error("Pending asset content mismatch");
      }
    }
  }
}
async function verifyAssets(db: Database, path: string, storage: HomeStorage) {
  await verifyPendingAssets(db, path, storage);
  const versions = db.query<Asset, []>(`SELECT o.project_id,o.extension_id,r.asset,
 (NOT o.joined OR EXISTS(SELECT 1 FROM operations p,json_each(p.touches) t
 WHERE p.owner_id=r.owner_id AND p.envelope IS NOT NULL AND p.settled_epoch IS NULL AND t.value=r.record_id)) AS required
 FROM records r JOIN owners o ON o.id=r.owner_id
 WHERE NOT r.deleted AND r.asset IS NOT NULL AND json_type(r.asset)='object'
 AND NOT EXISTS(SELECT 1 FROM json_each(r.native_sources) s WHERE json_type(s.value,'$.asset') IS NOT NULL)`);
  for (const row of versions.iterate()) {
    const { sha256, byteLength } = JSON.parse(row.asset);
    if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(byteLength) || byteLength < 0)
      throw Error("Invalid asset reference");
    const bytes = storage.version(
      join(dirname(path), "storage"),
      {
        workbenchId: row.project_id,
        extensionId: row.extension_id,
      },
      sha256,
    );
    const stat = await lstat(bytes).catch((error) => {
      if (error.code !== "ENOENT" || row.required) throw error;
    });
    if (stat && (!stat.isFile() || stat.size !== byteLength || (await digest(bytes)) !== sha256))
      throw Error("Asset content mismatch");
  }
}

// Only rebind installations shipped inside this home. Never resolve a
// missing package through the original installation or an external checkout.
async function relocateExtensions(db: Database, stage: string, ready: string, storage: HomeStorage) {
  type Source = { id: string; extension_id: string; source_path: string; source_hash: string | null };
  const sources = db.query<Source, []>("SELECT id,extension_id,source_path,source_hash FROM extensions");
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
    update.run(join(ready, relative), row.id);
  }
}
