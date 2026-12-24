import { and, eq, inArray } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { device_preferences as preferences } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";

const owner = { scope: "global", scope_id: "global", extension_id: "" } as const;
const defaults = {
  notifications_enabled: false,
  machine_tokens_enabled: false,
  teams_enabled: false,
  managed_extensions_enabled: false,
  sessions_widget_enabled: false,
  max_concurrent_sessions: null as number | null,
};
const scope = and(
  eq(preferences.scope, owner.scope),
  eq(preferences.scope_id, owner.scope_id),
  eq(preferences.extension_id, owner.extension_id),
);
export const createSqliteSettingsAppService = (db: SqliteDbClient) => {
  const getStored = () => readSqliteStoredSettings(db);
  const get = async () => {
    const stamp = new Date().toISOString();
    db.insert(preferences)
      .values({ ...owner, key: "settings_created_at", value: stamp, updated_at: stamp })
      .onConflictDoNothing()
      .run();
    return getStored()!;
  };
  return {
    get,
    getStored: async () => getStored(),
    update: async (input: Partial<typeof defaults>) => {
      await get();
      db.transaction(
        (tx) => {
          for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
            if (input[key] === undefined) continue;
            const value = input[key];
            const stamp = new Date().toISOString();
            tx.insert(preferences)
              .values({ ...owner, key, value, updated_at: stamp })
              .onConflictDoUpdate({
                target: [preferences.scope, preferences.scope_id, preferences.extension_id, preferences.key],
                set: { value, updated_at: stamp },
              })
              .run();
          }
        },
        { behavior: "immediate" },
      );
      return get();
    },
  };
};

export const readSqliteStoredSettings = (db: CoreClient) => {
  const rows = db
    .select()
    .from(preferences)
    .where(and(scope, inArray(preferences.key, ["settings_created_at", ...Object.keys(defaults)])))
    .all();
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  if (!values.has("settings_created_at")) return null;
  const created_at = values.get("settings_created_at") as string;
  const timestamps = rows.filter(({ key }) => key in defaults).map(({ updated_at }) => updated_at);
  return {
    id: "global",
    created_at,
    updated_at: timestamps.sort().at(-1) ?? created_at,
    notifications_enabled: (values.get("notifications_enabled") ?? false) as boolean,
    machine_tokens_enabled: (values.get("machine_tokens_enabled") ?? false) as boolean,
    teams_enabled: values.get("teams_enabled") === true,
    managed_extensions_enabled: values.get("managed_extensions_enabled") === true,
    sessions_widget_enabled: values.get("sessions_widget_enabled") === true,
    max_concurrent_sessions: (values.get("max_concurrent_sessions") ?? null) as number | null,
  };
};
