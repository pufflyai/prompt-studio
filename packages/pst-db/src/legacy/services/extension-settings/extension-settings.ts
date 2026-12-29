import { and, eq } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { preferences } from "../../../db/schemas/preferences";
import { type ExtensionSettingOwner, extensionSettingPreferenceOwner } from "../preferences/preference-owners";
import { preferenceOwnerWhere } from "../preferences/preferences";

export type { ExtensionSettingOwner, ExtensionSettingOwnerType } from "../preferences/preference-owners";

type ExtensionSettingKey = ExtensionSettingOwner & { key: string };
interface StoredSetting {
  value: unknown;
  created_at: string;
}
const result = (row: typeof preferences.$inferSelect, owner: ExtensionSettingOwner) => ({
  ...owner,
  key: row.key.slice("setting:".length),
  value_json: (row.value as StoredSetting).value,
  created_at: (row.value as StoredSetting).created_at,
  updated_at: row.updated_at,
});
export const createExtensionSettingsDBService = (db: DbClient) => {
  const ownerWhere = (owner: ExtensionSettingOwner) => preferenceOwnerWhere(extensionSettingPreferenceOwner(owner));
  const whereKey = (input: ExtensionSettingKey) => and(ownerWhere(input), eq(preferences.key, `setting:${input.key}`));
  return {
    async getValue(input: ExtensionSettingKey) {
      const [row] = await db.select().from(preferences).where(whereKey(input));
      return row ? result(row, input) : null;
    },
  };
};
