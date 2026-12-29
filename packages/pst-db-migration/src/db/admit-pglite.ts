import type { PGlite } from "@electric-sql/pglite";
import { createDatabaseAdmission } from "pst-db/migration";
import { currentRuntimeOperationOrigin } from "pst-diagnostics";

/**
 * PGlite routes query, exec and transaction through one exclusive section, and transaction
 * handles run inside it. Admitting that section schedules every top-level statement exactly once.
 * Pauses between slices let shutdown start mid-burst, so close waits for the admitted work first.
 */
export const admitPgliteWork = <Database extends Pick<PGlite, "_runExclusiveTransaction" | "close">>(
  database: Database,
  admission = createDatabaseAdmission({ closedMessage: "PGlite is closed" }),
) => {
  const exclusive = database._runExclusiveTransaction;
  database._runExclusiveTransaction = function <T>(this: Database, work: () => Promise<T>) {
    return admission.run(currentRuntimeOperationOrigin()?.extensionId, () => exclusive.call(this, work) as Promise<T>);
  };
  const close = database.close;
  database.close = async function (this: Database) {
    await admission.close();
    return close.call(this);
  };
  return database;
};
