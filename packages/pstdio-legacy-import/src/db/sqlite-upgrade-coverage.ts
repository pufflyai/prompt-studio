import type { Transaction } from "@electric-sql/pglite";
import { coreOwnerId, projectInfoDocumentId } from "pstdio-sync/records";
import type { readSqliteUpgradeInventory } from "./sqlite-upgrade-inventory";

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
  "asset_transfers",
  "board_views",
  "resource_numbers",
  "resource_links",
  "resource_prefixes",
  "activity_events",
  "automation_runs",
]);
export const checkRelayCoverage = async (
  tx: Transaction,
  inventory: Awaited<ReturnType<typeof readSqliteUpgradeInventory>>,
) => {
  const unresolved = inventory.tables.filter((t) => t.count > 0 && !covered.has(t.name));
  if (unresolved.length)
    throw new Error(`Incomplete legacy relay conversion: ${unresolved.map((t) => t.name).join(", ")}`);
  const invalid = await tx.query(
    `SELECT 1 FROM documents d JOIN owners o ON o.id=d.owner_id WHERE NOT (
    (d.kind='local' AND d.key='records') OR
    (d.kind='shared' AND d.key=$1 AND o.extension_id=$2)) LIMIT 1`,
    [projectInfoDocumentId, coreOwnerId],
  );
  if (invalid.rows.length) throw new Error("Unconverted legacy documents");
  const incomplete = await tx.query(
    `SELECT 1 FROM operations WHERE settled_epoch IS NULL AND envelope IS NULL LIMIT 1`,
  );
  if (incomplete.rows.length) throw new Error("Missing legacy operation envelope");
};
