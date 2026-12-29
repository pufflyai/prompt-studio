import type { PGlite } from "@electric-sql/pglite";
import { analyzeMissingRecordStatistics, analyzeRecordProjection } from "./record-projection-statistics";
import { scheduleCleanup } from "./schedule-cleanup";

/**
 * PGlite runs no autovacuum, so rewritten rows stay on disk until something vacuums them.
 * This applies the autovacuum default rule: a table, or its TOAST table, needs a vacuum once its
 * dead rows exceed 50 plus 20% of its estimated rows. The estimate is `reltuples`, which survives a
 * restart; PGlite starts every session with empty activity counters. A plain VACUUM makes the space
 * reusable without a rewrite. The running app leaves a full rewrite to offline maintenance.
 *
 * Those counters also forget dead rows left by earlier sessions, so `all` vacuums every table once.
 * A plain VACUUM skips pages the visibility map marks clean, so tables without leftovers cost little.
 */
export const vacuumDeadRows = async (
  db: PGlite,
  options: { all?: boolean; stopped?: () => boolean; onError?: (error: unknown, table?: string) => void } = {},
) => {
  const { rows } = await db.query<{ name: string }>(
    `SELECT c.oid::regclass::text AS name
     FROM pg_class c
     JOIN pg_stat_all_tables s ON s.relid = c.oid
     LEFT JOIN pg_class tc ON tc.oid = c.reltoastrelid
     LEFT JOIN pg_stat_all_tables t ON t.relid = c.reltoastrelid
     WHERE c.relnamespace = 'public'::regnamespace
       AND c.relkind = 'r'
       AND (
         $1
         OR s.n_dead_tup > 50 + 0.2 * greatest(c.reltuples, 0)
         OR coalesce(t.n_dead_tup, 0) > 50 + 0.2 * greatest(coalesce(tc.reltuples, 0), 0)
       )
     ORDER BY greatest(s.n_dead_tup, coalesce(t.n_dead_tup, 0)) DESC`,
    [options.all === true],
  );
  const vacuumed: string[] = [];
  for (const { name } of rows) {
    // PGlite runs each statement on the main thread, so yield between tables to let waiting requests run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (options.stopped?.()) break;
    try {
      // PGlite queues each statement behind any open transaction, so a vacuum never runs inside one.
      if (options.all && name === "records") {
        await db.exec(`VACUUM ${name}`);
        if (!options.stopped?.())
          await db.transaction((tx) => analyzeRecordProjection((statement) => tx.exec(statement)));
      } else {
        await db.exec(`VACUUM ${options.all ? "(ANALYZE) " : ""}${name}`);
      }
      vacuumed.push(name);
    } catch (error) {
      options.onError?.(error, name);
    }
  }
  return vacuumed;
};

export const startDeadRowCleanup = (
  db: PGlite,
  cleanupRetiredRows: (stopped: () => boolean) => Promise<void>,
  onError: (error: unknown, table?: string) => void,
  isQuiet: () => boolean,
) => {
  let firstPassPending = true;
  return scheduleCleanup(isQuiet, onError, async (interrupted) => {
    const all = firstPassPending;
    let vacuumFailed = false;
    await cleanupRetiredRows(interrupted);
    if (!interrupted())
      await vacuumDeadRows(db, {
        all,
        stopped: interrupted,
        onError: (error, table) => {
          vacuumFailed = true;
          onError(error, table);
        },
      });
    if (interrupted()) return;
    if (!vacuumFailed) firstPassPending = false;
    if (!all) await analyzeMissingRecordStatistics(db);
  });
};
