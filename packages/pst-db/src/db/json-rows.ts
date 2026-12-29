import { getTableColumns, sql, type Table } from "drizzle-orm";

// Only the service's fixed column names and types form SQL. The batch is
// bound once, including for large restores and records with arbitrary keys.
export function jsonRows(batch: string, alias: string, scalars: string[], nested: string[] = []) {
  const fields = [...scalars, ...nested].map((name) => {
    if (!/^[a-z_]+$/.test(name)) throw Error("Invalid JSON batch column");
    const path = sql.raw(`'$.${name}'`);
    const value = nested.includes(name) ? sql`nullif(value -> ${path},'null')` : sql`value ->> ${path}`;
    return sql`${value} AS ${sql.identifier(name)}`;
  });
  return sql`(SELECT ${sql.join(fields, sql`, `)} FROM json_each(${batch})) AS ${sql.identifier(alias)}`;
}

// Bound maintenance batches by stored payload size, including a conservative
// allowance for field names and scalar encodings.
export const rowBytes = (table: Table) =>
  sql`(${sql.join(
    Object.values(getTableColumns(table)).map(
      (column) => sql`coalesce(length(CAST(${column} AS BLOB)),0)+${column.name.length + 8}`,
    ),
    sql`+`,
  )})`;

export const binaryOrder = sql`COLLATE BINARY`;
