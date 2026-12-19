import { sql } from "drizzle-orm";
import { sessions } from "../db/schemas.sqlite";

// Stored run ownership must advance even when the clock stands still or moves backwards.
export const nextSessionRunStart = (timestamp: string) => sql<string>`CASE
  WHEN ${sessions.last_request_started} >= ${timestamp}
  THEN strftime('%Y-%m-%dT%H:%M:%fZ', ${sessions.last_request_started}, '+0.001 seconds')
  ELSE ${timestamp} END`;
