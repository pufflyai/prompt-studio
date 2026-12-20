import { createSqliteCoreServices, type SqliteDbClient } from "pst-db/sqlite";
import { createUpgradeJournal } from "pstdio-records";
import type { EventBus } from "../../features/sync/event-bus";
import { apiLogger } from "../../lib/logger";

const day = 86400000;
type Local = ReturnType<typeof createSqliteCoreServices>;
const issueNotice = (db: SqliteDbClient, local: Local, until: number) => {
  const key = "upgrade.rollbackNotice";
  const saved = local.meta.get(key);
  if (saved !== null) {
    if (
      typeof saved !== "object" ||
      !saved ||
      !("projectId" in saved) ||
      typeof saved.projectId !== "string" ||
      !("id" in saved) ||
      typeof saved.id !== "string"
    )
      throw new Error("Invalid SQLite rollback notice");
    return { id: saved.id, projectId: saved.projectId };
  }
  const first = local.projects.page(undefined, 1)[0];
  if (!first) return;
  return db.transaction(
    (tx) => {
      const { meta, notifications } = createSqliteCoreServices(tx);
      const date = new Date(until).toISOString();
      const row = notifications.create({
        project_id: first.id,
        source: "api",
        origin: "core",
        actor_type: "system",
        kind: "info",
        title: "This device now uses SQLite",
        body: `Until ${date.slice(0, 10)} UTC, this device keeps a local copy of record edits for rollback across all projects. Dismissing this notice deletes that copy and stops recording edits. Restoring the previous version does not replay new sessions or notifications.`,
        expires_at: date,
      });
      const notice = { projectId: first.id, id: row.id };
      meta.set(key, notice);
      return notice;
    },
    { behavior: "immediate" },
  );
};

export const openRollbackJournal = (home: string, db: SqliteDbClient, local: Local, events: EventBus) => {
  const { meta } = local;
  if (meta.get("converted") !== true) return;
  const key = "upgrade.convertedAt";
  const saved = meta.get(key);
  const started = saved ?? Date.now();
  if (typeof started !== "number" || !Number.isSafeInteger(started) || started < 0)
    throw new Error("Invalid SQLite conversion time");
  if (saved === null) meta.set(key, started);
  const until = started + 30 * day;
  let dismissed = meta.get("upgrade.dismissed") === true;
  const notice = !dismissed && Date.now() < until ? issueNotice(db, local, until) : undefined;
  const refresh = () => {
    if (!notice || dismissed) return;
    if (local.notifications.get(notice.projectId, notice.id)?.status === "dismissed") {
      meta.set("upgrade.dismissed", true);
      dismissed = true;
    }
  };
  refresh();
  const journal = createUpgradeJournal(home, () => Date.now() < until && !dismissed);
  if (!journal.enabled) return;
  let timer: ReturnType<typeof setTimeout>;
  const check = () => {
    clearTimeout(timer);
    try {
      refresh();
      journal.expire();
      if (journal.enabled) timer = setTimeout(check, Math.min(day, Math.max(1, until - Date.now()))).unref();
    } catch (err) {
      apiLogger.warn({ err, event: "records.rollback.cleanup_failed" }, "Retrying cleanup of the rollback log");
      timer = setTimeout(check, 60000).unref();
    }
  };
  const unsubscribe = events.subscribe((event) => {
    if (!journal.enabled || event.table !== "notifications" || !notice || event.op !== "set") return;
    if (typeof event.data !== "object" || !event.data || !("id" in event.data) || event.data.id !== notice.id) return;
    // Only a committed dismissal of this core notice can end the device-wide log.
    check();
  });
  check();
  return {
    journal,
    close: () => {
      unsubscribe();
      clearTimeout(timer);
    },
  };
};
