import type { Database } from "bun:sqlite";
import { lstat } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import { resolveFileStoragePath } from "pst-storage";
import { createDocumentFiles } from "../../services/extension-storage/document-files";
import { createRecoveryFiles } from "../../services/extension-storage/recovery-files";
import { digest } from "./backup";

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
export async function verifyReferences(db: Database, path: string) {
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
export async function relocateUploads(db: Database, stage: string, ready: string) {
  const update = db.query("UPDATE files SET storage_path=? WHERE id=?");
  const uploads = db.query<Upload, []>("SELECT id,project_id,storage_path,size_bytes,hash FROM files");
  for (const row of uploads.iterate()) {
    if (!row.project_id || !row.id) throw Error("Invalid upload identity");
    const relative = resolveFileStoragePath("storage", row.project_id, row.id);
    if (!isAbsolute(row.storage_path) || !row.storage_path.endsWith(sep + relative))
      throw Error("Unsupported upload location");
    const staged = join(stage, relative);
    const stat = await lstat(staged);
    if (!stat.isFile() || stat.size !== row.size_bytes || (row.hash !== null && (await digest(staged)) !== row.hash))
      throw Error("Upload content mismatch");
    update.run(join(ready, relative), row.id);
  }
}
