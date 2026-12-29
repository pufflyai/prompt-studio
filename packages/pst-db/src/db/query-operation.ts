import { createHash } from "node:crypto";
import { finishRuntimeOperation, runRuntimeOperation, startRuntimeOperation } from "pst-diagnostics";

const statementKinds = new Set([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "WITH",
  "CREATE",
  "ALTER",
  "DROP",
  "TRUNCATE",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
  "SAVEPOINT",
  "RELEASE",
  "SET",
  "SHOW",
  "RESET",
  "EXPLAIN",
  "ANALYZE",
  "VACUUM",
  "CALL",
  "DO",
  "COPY",
  "GRANT",
  "REVOKE",
]);

export const queryMeasurements = (statement: string) => {
  const kind = /^\s*(\w+)/.exec(statement)?.[1]?.toUpperCase() ?? "UNKNOWN";
  return {
    statement: statementKinds.has(kind) ? kind : "UNKNOWN",
    queryHash: createHash("sha256").update(statement).digest("hex"),
  };
};

export const startQuery = (statement: string) => {
  const operation = startRuntimeOperation("database.query");
  if (!operation) return;
  operation.measurements = queryMeasurements(statement);
  return operation;
};

export function observeStatement<T extends { rows: unknown[] } | unknown[]>(sql: string, run: () => Promise<T>) {
  const operation = startQuery(sql);
  if (!operation) return run();
  return runRuntimeOperation(operation, run).then(
    (result) => {
      finishRuntimeOperation(operation, {
        rows: Array.isArray(result) ? result.length : result.rows.length,
        failed: false,
      });
      return result;
    },
    (error) => {
      finishRuntimeOperation(operation, { failed: true });
      throw error;
    },
  );
}
