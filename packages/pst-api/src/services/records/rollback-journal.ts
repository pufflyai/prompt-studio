import type { createSqliteCoreServices } from "pst-db/sqlite";
import { createUpgradeJournal } from "pstdio-records";
import { apiLogger } from "../../lib/logger";

const day = 86400000;
type Local = ReturnType<typeof createSqliteCoreServices>;
export const openRollbackJournal = (home: string, local: Local) => {
  const { meta } = local;
  if (meta.get("converted") !== true) return;
  const key = "upgrade.convertedAt";
  const saved = meta.get(key);
  const started = saved ?? Date.now();
  if (typeof started !== "number" || !Number.isSafeInteger(started) || started < 0)
    throw new Error("Invalid SQLite conversion time");
  const until = started + 30 * day;
  if (saved === null) {
    meta.set(key, started);
    apiLogger.info(
      { event: "records.rollback.started", expires_at: new Date(until).toISOString() },
      "This device now uses SQLite. A local copy of record edits is retained for rollback for up to 30 days.",
    );
  }
  const dismissed = meta.get("upgrade.dismissed") === true;
  const journal = createUpgradeJournal(home, () => Date.now() < until && !dismissed);
  if (!journal.enabled) return;
  let timer: ReturnType<typeof setTimeout>;
  const check = () => {
    clearTimeout(timer);
    try {
      journal.expire();
      if (journal.enabled) timer = setTimeout(check, Math.min(day, Math.max(1, until - Date.now()))).unref();
    } catch (err) {
      apiLogger.warn({ err, event: "records.rollback.cleanup_failed" }, "Retrying cleanup of the rollback log");
      timer = setTimeout(check, 60000).unref();
    }
  };
  check();
  return { journal, close: () => clearTimeout(timer) };
};
