import type { Database } from "bun:sqlite";
import { createDocumentFiles } from "../../services/extension-storage/document-files";
import { createRecoveryFiles } from "../../services/extension-storage/recovery-files";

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
    for (const tail of head.updates) await files.read(row.project_id, row.id, "update", tail);
  }
  const recovery = createRecoveryFiles(`${path}-recovery`);
  for (const row of db
    .query<RecoveryRow, []>("SELECT project_id,hours,sha256,bytes FROM recovery_point_owners")
    .iterate()) {
    await recovery.read(row.project_id, row.hours, row);
  }
}
