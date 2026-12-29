import type { Assume } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schemas.pg";

// Both sessions implement the same typed query builder and result envelope.
// Driver handles, process control and maintenance stay behind the opener.
type Result<Row> = { rows: Row[]; affectedRows?: number; fields: { name: string; dataTypeID: number }[] };
export interface QueryResult extends PgQueryResultHKT {
  readonly type: Result<Assume<this["row"], Record<string, unknown>>>;
}
export type DbClient = PgDatabase<QueryResult, typeof schema>;
