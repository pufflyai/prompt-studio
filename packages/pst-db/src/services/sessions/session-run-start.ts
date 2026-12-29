import { sql } from "drizzle-orm";
import { sessions } from "../../db/sqlite/tables";

// Compute from the stored row so concurrent starts and clock changes cannot reuse a run identity.
export const nextSessionRunStart = (timestamp: string) =>
  sql`next_run_start(${timestamp},${sessions.last_request_started})`;
