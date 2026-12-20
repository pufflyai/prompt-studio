import { isDeepStrictEqual } from "node:util";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { createSqliteMetaService } from "./local-state";
import { createSqliteNotificationsService } from "./notifications";

const key = "upgrade.interruptedRuns";
type Interrupted = { projectId: string; count: number };
// Keep the copied inbox identical to the legacy source throughout verification.
// Only project IDs and counts are needed, never the automation inputs.
export const stageUpgradeNotifications = (db: SqliteDbClient, interrupted: Interrupted[]) => {
  const meta = createSqliteMetaService(db);
  const previous = meta.get(key);
  if (previous === null) {
    if (interrupted.length) meta.set(key, interrupted);
  } else if (!isDeepStrictEqual(previous, interrupted))
    throw new Error("Interrupted automation counts do not match the upgrade");
};

const verify = (value: unknown): value is Interrupted[] =>
  Array.isArray(value) &&
  value.every(
    (row) =>
      typeof row?.projectId === "string" &&
      row.projectId.length > 0 &&
      Number.isSafeInteger(row.count) &&
      row.count > 0,
  ) &&
  new Set(value.map((row) => row.projectId)).size === value.length;

// A single transaction consumes the staged counts. Restarting cannot duplicate
// a notice or recreate one that the user has since dismissed.
export const deliverUpgradeNotifications = (db: SqliteDbClient) => {
  const state = createSqliteMetaService(db);
  if (state.get("converted") !== true || state.get(key) === null) return;
  db.transaction(
    (tx) => {
      const meta = createSqliteMetaService(tx);
      const counts = meta.get(key);
      if (counts === null) return;
      if (!verify(counts)) throw new Error("Invalid interrupted automation counts");
      const inbox = createSqliteNotificationsService(tx);
      for (const { projectId, count } of counts) {
        inbox.create({
          project_id: projectId,
          origin: "core",
          source: "automation",
          actor_type: "system",
          kind: "info",
          title: `${count} automation ${count === 1 ? "run" : "runs"} did not resume after the upgrade`,
          body: "Check whether each action finished before retrying it. Callers can retry each run with its original idempotency key.",
        });
      }
      meta.remove(key);
    },
    { behavior: "immediate" },
  );
};
