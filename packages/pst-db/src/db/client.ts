import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PgliteQueryResultHKT } from "drizzle-orm/pglite";
import type * as schema from "./schemas.pg";

// Both sessions implement the same typed query builder and result envelope.
// Driver handles, process control and maintenance stay behind the opener.
export type DbClient = PgDatabase<PgliteQueryResultHKT, typeof schema>;
