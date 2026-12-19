import { eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { sessions } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
export const createSessionRead = (db: SqliteDbClient) => (id: string) =>
  db.select(sessionColumns).from(sessions).where(eq(sessions.id, id)).get() ?? null;
