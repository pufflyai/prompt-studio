import type { Transaction } from "@electric-sql/pglite";
import { coreOwnerId, projectInfoDocumentId } from "pst-sync/records";
import { directoryMarker } from "../services/extension-storage/document-directory";
import { readFileDocumentState } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import { encodeOrderedJson } from "../services/extension-storage/ordered-sql";
import type { recoveryFilesFor } from "../services/extension-storage/recovery-files";
import type { documents } from "./schemas/documents";
import { defaultChoicePattern } from "./sqlite-upgrade-defaults";
import type { readSqliteUpgradeInventory } from "./sqlite-upgrade-inventory";
import { sharedHistoryKey } from "./sqlite-upgrade-metadata";
import { checkPrivateCoverage } from "./sqlite-upgrade-private-cursors";

// Staging can be exercised incrementally. An eligible relay candidate must
// have no unaccounted source rows, even in a table from a different release.
const covered = new Set([
  "projects",
  "extensions",
  "project_extensions",
  "files",
  "workspaces",
  "sessions",
  "session_queue_entries",
  "session_submissions",
  "credentials",
  "automation_tokens",
  "notifications",
  "preferences",
  "owners",
  "records",
  "operations",
  "documents",
  "history_rows",
  "history_sources",
  "log_streams",
  "log_entries",
  "file_projections",
  "asset_transfers",
  "board_views",
  "skills",
  "resource_numbers",
  "resource_links",
  "resource_prefixes",
  "activity_events",
  "automation_runs",
  // These snapshots are retained in the original database and sidecars for rollback only.
  "recovery_points",
  "recovery_point_owners",
]);
export const checkRelayCoverage = async (
  tx: Transaction,
  inventory: Awaited<ReturnType<typeof readSqliteUpgradeInventory>>,
  recovery: ReturnType<typeof recoveryFilesFor>,
  files: ReturnType<typeof documentFilesFor>,
) => {
  const unresolved = inventory.tables.filter((t) => t.count > 0 && !covered.has(t.name));
  if (unresolved.length)
    throw new Error(`Incomplete legacy relay conversion: ${unresolved.map((t) => t.name).join(", ")}`);
  const expected = inventory.tables.find((t) => t.name === "recovery_point_owners")?.count ?? 0;
  if (expected) {
    const references = await tx.query<{ project_id: string; hours: number; sha256: string; bytes: string }>(
      `SELECT r.project_id,r.hours,r.sha256,r.bytes::text FROM recovery_point_owners r
       JOIN recovery_points p USING(project_id,hours)
       JOIN owners o ON o.id=r.owner_id AND o.project_id=r.project_id`,
    );
    if (references.rows.length !== expected) throw new Error("Invalid recovery point owner");
    for (const row of references.rows)
      await recovery.verifyBackup(row.project_id, row.hours, { sha256: row.sha256, bytes: Number(row.bytes) });
  }
  await checkPrivateCoverage(tx, inventory.owners);
  await tx.query(
    `DECLARE unclaimed_documents NO SCROLL CURSOR FOR SELECT d.*,o.project_id FROM documents d JOIN owners o ON o.id=d.owner_id WHERE NOT (
    (d.kind='local' AND d.key='records') OR
    (d.kind='local' AND o.extension_id=$2 AND d.key LIKE $4) OR
    (d.kind='shared' AND d.key=$1 AND o.extension_id=$2) OR
    (d.kind='shared' AND d.key=$3 AND o.extension_id=$3) OR
    (d.kind IN ('local','shared') AND d.key LIKE '["native-markdown",%') OR
    (d.kind='local' AND d.key LIKE '["ordered-native-field",%') OR
    (d.kind='room' AND EXISTS (SELECT 1 FROM documents parent
      WHERE parent.id=d.room_of AND parent.owner_id=d.owner_id AND parent.key LIKE '["native-markdown",%')) OR
    (d.kind='local' AND d.key LIKE '["ordered-native-room",%' AND EXISTS (
      SELECT 1 FROM documents room WHERE room.owner_id=d.owner_id AND room.kind='room'
      AND room.key='["editor-room",' || substr(d.key,length('["ordered-native-room",')+1))))`,
    [projectInfoDocumentId, coreOwnerId, sharedHistoryKey, defaultChoicePattern],
  );
  // The legacy discovery sweep only records that its directory was initialized.
  // Never discard another local document just because its key looks like a marker.
  const ready = Buffer.from(encodeOrderedJson({ ready: true }));
  while (true) {
    const { rows } = await tx.query<typeof documents.$inferSelect & { project_id: string }>(
      "FETCH FORWARD 100 FROM unclaimed_documents",
    );
    if (!rows.length) break;
    for (const row of rows) {
      if (
        row.kind !== "local" ||
        row.key !== directoryMarker ||
        row.target !== null ||
        row.room_of !== null ||
        !ready.equals(await readFileDocumentState(files, row.project_id, row))
      )
        throw new Error("Unconverted legacy documents");
    }
  }
  await tx.exec("CLOSE unclaimed_documents");
  const incomplete = await tx.query(
    `SELECT 1 FROM operations WHERE settled_epoch IS NULL AND envelope IS NULL LIMIT 1`,
  );
  if (incomplete.rows.length) throw new Error("Missing legacy operation envelope");
};
