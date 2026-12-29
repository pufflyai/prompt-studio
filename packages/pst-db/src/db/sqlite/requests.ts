import type { Database, SQLQueryBindings } from "bun:sqlite";
import {
  type AggregateRequest,
  executeAggregate,
  executePage,
  type PageRequest,
} from "../../services/extension-storage/sqlite-record-queries";
export type Request = { transaction?: boolean } & (
  | PageRequest
  | AggregateRequest
  | { type: "control"; sql: string }
  | { type: "values" | "execute"; sql: string; params: SQLQueryBindings[] }
);
type Results = {
  page: Awaited<ReturnType<typeof executePage>>;
  aggregate: Awaited<ReturnType<typeof executeAggregate>>;
  control: undefined;
  values: unknown[][];
  execute: { rows: unknown[]; fields: unknown[]; affectedRows: number };
};
export type Response<T extends Request> = Results[T["type"]];
export type Connection = { local?: Database; send: <T extends Request>(request: T) => Promise<Response<T>> };

export function execute<T extends Request>(db: Database, request: T): Promise<Response<T>>;
export async function execute(db: Database, request: Request): Promise<Response<Request>> {
  // SQLITE_FULL and ON CONFLICT ROLLBACK can end a transaction while other
  // statements are already queued. Never execute those siblings in autocommit.
  if (request.transaction && !db.inTransaction) {
    if (request.type === "control" && request.sql.startsWith("ROLLBACK")) return;
    throw Error("SQLite transaction has already rolled back");
  }
  switch (request.type) {
    case "page":
      return executePage(db, request);
    case "aggregate":
      return executeAggregate(db, request);
    case "control":
      db.exec(request.sql);
      return;
    case "values":
      return db.query(request.sql).values(...request.params);
    case "execute": {
      const statement = db.query(request.sql);
      if (!statement.columnNames.length)
        return { rows: [], fields: [], affectedRows: statement.run(...request.params).changes };
      const rows = statement.all(...request.params);
      return { rows, fields: [], affectedRows: rows.length };
    }
  }
}
