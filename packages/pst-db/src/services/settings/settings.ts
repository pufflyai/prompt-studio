import type { DbClient } from "../../db/connection.pglite";
import { preferences as table } from "../../db/schemas/preferences";
import { createPreferencesDBService } from "../preferences/preferences";

import { defaults, owner, type Settings, settingsValues } from "./settings-values";

export const createSettingsDBService = (db: DbClient) => {
  const preferences = createPreferencesDBService(db);
  const getStored = async () => {
    const rows = await preferences.list(owner);
    return settingsValues(rows);
  };
  const get = async () => {
    const stamp = new Date().toISOString();
    // Creation time is part of the existing settings sync row and cannot be derived from later edits.
    await db
      .insert(table)
      .values({
        ...owner,
        key: "settings_created_at",
        value: stamp,
        sync: "device",
        updated_at: stamp,
      })
      .onConflictDoNothing();
    return (await getStored())!;
  };
  const update = async (input: Partial<Settings>) => {
    await get();
    await db.transaction(async (tx) => {
      const store = createPreferencesDBService(tx);
      for (const key of Object.keys(defaults) as (keyof Settings)[]) {
        if (input[key] === undefined) continue;
        await store.set({ ...owner, key, value: input[key], sync: "device" });
      }
    });
    return get();
  };
  return { get, getStored, update };
};
