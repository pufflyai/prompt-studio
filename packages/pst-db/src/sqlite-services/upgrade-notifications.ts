import { isDeepStrictEqual } from "node:util";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { createSqliteMetaService } from "./local-state";

const key = "upgrade.interruptedRuns";
type Interrupted = { projectId: string; count: number };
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

// Do not report interrupted runs until the verified conversion has been promoted.
export const deliverUpgradeNotifications = (db: SqliteDbClient, report: (run: Interrupted) => void) => {
  const meta = createSqliteMetaService(db);
  if (meta.get("converted") !== true) return;
  const counts = meta.get(key);
  if (counts === null) return;
  if (!verify(counts)) throw new Error("Invalid interrupted automation counts");
  for (const run of counts) report(run);
  meta.remove(key);
};
