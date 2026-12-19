import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteAppOperation } from "./operation-owner";

// Filesystem callbacks are async; serialize a file's mutations without holding SQLite across an await.
export const withSqliteFile = <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) =>
  withSqliteAppOperation(db, `file:${id}`, run);
