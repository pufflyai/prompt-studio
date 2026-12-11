import { and, eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { device_preferences as preferences } from "../db/schemas.sqlite";

const key = { scope: "global", scope_id: "global", extension_id: "", key: "environment_id" } as const;
export const createSqliteEnvironmentAppService = (db: SqliteDbClient) => {
  let environment: Promise<{ environmentId: string }> | undefined;
  const load = async () => {
    db.insert(preferences)
      .values({ ...key, value: crypto.randomUUID(), updated_at: new Date().toISOString() })
      .onConflictDoNothing()
      .run();
    const value = db
      .select({ value: preferences.value })
      .from(preferences)
      .where(
        and(
          eq(preferences.scope, key.scope),
          eq(preferences.scope_id, key.scope_id),
          eq(preferences.extension_id, key.extension_id),
          eq(preferences.key, key.key),
        ),
      )
      .get()?.value;
    if (typeof value !== "string" || !value) throw new Error("Invalid local environment identity");
    return { environmentId: value };
  };
  return {
    get: () =>
      (environment ??= load().catch((error) => {
        environment = undefined;
        throw error;
      })),
  };
};
