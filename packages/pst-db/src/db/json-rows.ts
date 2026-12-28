import { getTableColumns, sql, type Table } from "drizzle-orm";
import { dialectExpression } from "./sqlite/dialect";

// Only the service's fixed column names and types form SQL. The batch is
// bound once, including for large restores and records with arbitrary keys.
export function jsonRows(batch: string, alias: string, columns: string) {
  const fields = columns.split(",").map((column) => {
    const match = /^([a-z_]+) (text|bigint|jsonb|boolean)$/.exec(column.trim());
    if (!match) throw Error("Invalid JSON batch column");
    const name = match[1]!;
    const path = sql.raw(`'$.${name}'`);
    const value = match[2] === "jsonb" ? sql`nullif(value -> ${path},'null')` : sql`value ->> ${path}`;
    return sql`${value} AS ${sql.identifier(name)}`;
  });
  return dialectExpression(
    sql`jsonb_to_recordset(${batch}::jsonb) AS ${sql.identifier(alias)}(${sql.raw(columns)})`,
    sql`(SELECT ${sql.join(fields, sql`, `)} FROM json_each(${batch})) AS ${sql.identifier(alias)}`,
  );
}

// Bound maintenance batches by stored payload size, including a conservative
// allowance for field names and scalar encodings.
export const rowBytes = (table: Table) =>
  dialectExpression(
    sql<number>`octet_length(row_to_json(${table})::text)`,
    sql`(${sql.join(
      Object.values(getTableColumns(table)).map(
        (column) => sql`coalesce(length(CAST(${column} AS BLOB)),0)+${column.name.length + 8}`,
      ),
      sql`+`,
    )})`,
  );
