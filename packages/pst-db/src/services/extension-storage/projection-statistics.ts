import { sql } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { analyzeRecordProjection } from "../../db/record-projection-statistics";
import { isSqlite } from "../../db/sqlite/driver";

/**
 * PGlite runs no autovacuum, so storage keeps planner statistics for its query projection.
 * Without them, Postgres guesses that an in-list matches most rows and scans the whole owner.
 * This uses the autovacuum default rule: analyze after 50 rows plus 10% of the table changed.
 * PGlite reports pg_stat change counters late, so writers count their own projected rows.
 */
export const createProjectionStatistics = (
  db: Pick<DbClient, "execute" | "transaction">,
  table: "records" | "log_entries" = "records",
) => {
  let changed = 0;
  let pending: Promise<void> | undefined;
  const stale = async () => {
    if (changed <= 50) return false;
    const { rows } = await db.execute<{ rows: number }>(
      sql`SELECT greatest(reltuples, 0) AS rows FROM pg_class WHERE relname = ${table}`,
    );
    return changed > 50 + 0.1 * Number(rows[0]?.rows ?? 0);
  };
  const run = async () => {
    while (await stale()) {
      changed = 0;
      if (table === "records") {
        await db.transaction((tx) => analyzeRecordProjection((statement) => tx.execute(sql.raw(statement))));
      } else {
        await db.execute(sql`ANALYZE ${sql.identifier(table)}`);
      }
    }
  };
  return {
    /** Runs after the committed write, never inside a read or a write transaction. */
    record: (rows: number) => {
      if (isSqlite(db)) return;
      changed += rows;
      // Even an empty table needs more than 50 changes before statistics can be stale.
      if (pending || changed <= 50) return;
      pending = run().finally(() => {
        pending = undefined;
      });
      // A failed refresh leaves statistics stale; flush reports it, the write already succeeded.
      pending.catch(() => {});
    },
    flush: async () => {
      while (pending) await pending;
    },
  };
};
