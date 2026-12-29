import type { Database } from "bun:sqlite";
import type { Transaction } from "@electric-sql/pglite";
import type { Json, StorageRecordIndex } from "pst-sync-contracts";
import { queryDefinitionName } from "../../services/extension-storage/record-index-lifecycle";
import { decodeProjectionValue } from "../../services/extension-storage/record-projection-codec";

// The old count triggers materialized auxiliary relations outside the application
// schema. Only exclude a relation if both its declaration and its columns match.
export async function countCaches(tx: Transaction) {
  const { rows } = await tx.query<{ name: string; shape: string }>(`
 WITH declared AS (
  SELECT value->>'database_name' AS prefix, value->'definition' AS definition
  FROM owners CROSS JOIN LATERAL jsonb_each(record_indexes)
  WHERE value->>'database_name' ~ '^storage_(host|query)_v4_[a-f0-9]{32}$'
  AND jsonb_array_length(value->'definition'->'countBy')>0
 )
 SELECT table_name AS name,string_agg(column_name||':'||udt_name,',' ORDER BY ordinal_position) AS shape
 FROM information_schema.columns c
 WHERE table_schema='public' AND EXISTS (
  SELECT 1 FROM declared WHERE c.table_name IN (prefix||'_c',prefix||'_r')
   OR (definition ? 'identity' AND c.table_name=prefix||'_i'))
 GROUP BY table_name`);
  const expected = new Map([
    ["_c", "dims:jsonb,n:int8"],
    ["_r", "address:text,rid:text,dims:jsonb"],
    ["_i", "rid:text,mapped:bool,named:bool"],
  ]);
  return new Set(rows.filter((row) => expected.get(row.name.slice(-2)) === row.shape).map((row) => row.name));
}

// Preserve the query declarations, but never claim that a physical index
// survived. This also keeps rollback from consulting nonexistent count tables.
export async function normalizeIndexNames(db: Database) {
  type Owner = { id: number; project_id: string; extension_id: string; record_indexes: string };
  const owners = db.query<Owner, []>(
    "SELECT id,project_id,extension_id,record_indexes FROM owners WHERE record_indexes <> '{}'",
  );
  const update = db.query("UPDATE owners SET record_indexes=? WHERE id=?");
  for (const row of owners.all()) {
    const entries: Record<string, { definition: Json; database_name: string }> = JSON.parse(row.record_indexes);
    let changed = false;
    for (const entry of Object.values(entries)) {
      if (!/^storage_(host|query)_v[34]_[a-f0-9]{32}$/.test(entry.database_name)) continue;
      const owner = { workbenchId: row.project_id, extensionId: row.extension_id };
      entry.database_name = await queryDefinitionName(
        owner,
        row.id,
        decodeProjectionValue(entry.definition) as unknown as StorageRecordIndex,
      );
      changed = true;
    }
    if (changed) update.run(JSON.stringify(entries), row.id);
  }
}
