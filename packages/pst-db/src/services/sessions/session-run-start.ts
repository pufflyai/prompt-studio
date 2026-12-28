import { sql } from "drizzle-orm";
import { sessions } from "../../db/schemas.pg";
import { dialectExpression } from "../../db/sqlite/dialect";

// Compute from the stored row so concurrent starts and clock changes cannot reuse a run identity.
export const nextSessionRunStart = (timestamp: string) =>
  dialectExpression(
    sql<string>`greatest(${timestamp}::timestamptz, ${sessions.last_request_started} + interval '1 millisecond')`,
    sql`greatest(${timestamp},strftime('%Y-%m-%dT%H:%M:%fZ',${sessions.last_request_started},'+0.001 seconds'))`,
  );
