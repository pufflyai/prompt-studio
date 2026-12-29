import type { Database } from "bun:sqlite";
import type { Transaction } from "@electric-sql/pglite";
import { identityQueryKey, identityQueryMarker } from "../../legacy/db/query-markers";
import { formatDatabasePrefix } from "../../legacy/services/extension-storage/record-format-key";
import { projectionKey } from "../../services/extension-storage/record-projection-codec";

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

// Only declarations survive. Index names, old formatting caches and duplicated
// core identities have no meaning in the new database.
export function importDeclarations(db: Database) {
  const update = db.query("UPDATE owners SET record_indexes=? WHERE id=?");
  const strip = db.query(
    "UPDATE records SET query_values=json_remove(query_values,?) WHERE owner_id=? AND json_type(query_values,?) IS NOT NULL",
  );
  const owners = db.query<{ id: number; extension_id: string; record_indexes: string }, []>(
    "SELECT id,extension_id,record_indexes FROM owners WHERE record_indexes <> '{}' OR extension_id='pstdio'",
  );
  for (const row of owners.all()) {
    const core = row.extension_id === "pstdio";
    const entries: Record<string, { definition: unknown; database_name: string }> = JSON.parse(row.record_indexes);
    const remove = (key: string) => {
      const path = "$." + JSON.stringify(projectionKey(key));
      strip.run(path, row.id, path);
    };
    if (core) remove(identityQueryKey);
    const declarations = Object.entries(entries).flatMap(([name, value]) => {
      if (core && name === identityQueryMarker) return [];
      if (value.database_name.startsWith(formatDatabasePrefix)) {
        remove(name);
        return [];
      }
      if (!value.definition) throw Error("Invalid legacy query declaration");
      return [[name, value.definition]];
    });
    update.run(JSON.stringify(Object.fromEntries(declarations)), row.id);
  }
}
