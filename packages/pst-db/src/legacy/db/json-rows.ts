import { sql, type Table } from "drizzle-orm";

// Only the service's fixed column names and types form SQL. The batch is
// bound once, including for large restores and records with arbitrary keys.
export function jsonRows(batch: string, alias: string, columns: string) {
  return sql`jsonb_to_recordset(${batch}::jsonb) AS ${sql.identifier(alias)}(${sql.raw(columns)})`;
}

// Bound maintenance batches by stored payload size, including a conservative
// allowance for field names and scalar encodings.
export const rowBytes = (table: Table) => sql<number>`octet_length(row_to_json(${table})::text)`;

export const binaryOrder = sql`COLLATE "C"`;
