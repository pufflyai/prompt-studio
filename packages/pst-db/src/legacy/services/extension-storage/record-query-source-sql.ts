import { type SQL, sql } from "drizzle-orm";
import type { StorageIndexField, StorageRecordIndex } from "pst-sync-contracts";
import { projectionKey, projectionStringTag } from "../../../services/extension-storage/record-projection-codec";
export const sqlLiteral = (value: string) => sql.raw(`'${value.replaceAll("'", "''")}'`);
export const column = (name: string, alias?: string) =>
  alias ? sql`${sql.identifier(alias)}.${sql.identifier(name)}` : sql`${sql.identifier(name)}`;
export const recordPrefixSql = (index: StorageRecordIndex, alias: string | undefined, physical: boolean) => {
  if (index.prefix === undefined) return sql``;
  const id = column("record_id", alias);
  const primary = sql`starts_with(${id},${sqlLiteral(index.prefix)})`;
  if (!index.legacyRecordPrefix) return sql`AND ${primary}`;
  const legacy = sqlLiteral(index.legacyRecordPrefix);
  const include = physical
    ? primary
    : sql`(${primary} AND NOT EXISTS (
    SELECT 1 FROM records old_item WHERE old_item.owner_id=${column("owner_id", alias ?? "records")}
    AND old_item.revision IS NOT NULL AND NOT old_item.deleted AND old_item.record_id=
    ${legacy} || substr(${column("record_id", alias ?? "records")},char_length(${sqlLiteral(index.prefix)})+1)))`;
  return sql`AND (starts_with(${id},${legacy}) OR ${include})`;
};
const recordAncestorsSql = (source: SQL, path: SQL[]) => {
  const parents = path.map(
    (_, position) =>
      sql`jsonb_typeof(${source} #> ARRAY[${sql.join(path.slice(0, position), sql`, `)}]::text[]) = 'object'`,
  );
  return parents.length ? sql.join(parents, sql` AND `) : sql`true`;
};

export const storedFieldSql = (index: StorageRecordIndex, field: StorageIndexField, alias?: string) => {
  const path = (field.path ?? []).map((part) => sqlLiteral(projectionKey(part)));
  const raw = column("value", alias);
  const source = index.legacyRecordPrefix
    ? sql`(CASE WHEN starts_with(${column("record_id", alias)}, ${sqlLiteral(index.legacyRecordPrefix)}) THEN ${raw} -> ${sqlLiteral(projectionKey("value"))} ELSE ${raw} END)`
    : raw;
  const value = sql`(${source} #> ARRAY[${sql.join(path, sql`, `)}]::text[])`;
  const ancestors = recordAncestorsSql(source, path);
  const type = field.type === "array" ? "array" : field.type;
  const validArray =
    field.type === "array"
      ? sql`AND NOT jsonb_path_exists(${value}, ${sqlLiteral(`$[*] ? (@.type() != "string" && !exists(@.${JSON.stringify(projectionStringTag)}))`)})`
      : sql``;
  const encodedString =
    field.type === "string"
      ? sql`OR (jsonb_typeof(${value}) = 'object' AND ${value} ? ${sqlLiteral(projectionStringTag)})`
      : sql``;
  const validObject = field.type === "object" ? sql`AND NOT (${value} ? ${sqlLiteral(projectionStringTag)})` : sql``;
  return sql`(CASE WHEN (${ancestors}) AND (${value} = 'null'::jsonb OR (jsonb_typeof(${value}) = ${sqlLiteral(type)} ${validArray} ${validObject}) ${encodedString}) THEN ${value} ELSE NULL END)`;
};
