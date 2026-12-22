import type { SqliteDbClient } from "../db/connection.sqlite";
import { withSqliteAppOperation } from "./operation-owner";

export const withSessionOperation = <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) =>
  withSqliteAppOperation(db, `session:${id}`, run);
export const withWorkspaceOperation = <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) =>
  withSqliteAppOperation(db, `workspace:${id}`, run);
