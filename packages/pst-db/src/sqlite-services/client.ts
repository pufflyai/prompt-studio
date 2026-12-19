import type { SqliteDbClient } from "../db/connection.sqlite";

export type CoreClient = Pick<
  SqliteDbClient,
  "select" | "selectDistinct" | "insert" | "update" | "delete" | "transaction"
>;
export const now = () => new Date().toISOString();
