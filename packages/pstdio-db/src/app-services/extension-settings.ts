import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import type { CorePreferenceAdmission, CorePreferenceRow, CorePreferenceSync } from "./core-preferences";
import { createSqliteExtensionOwners } from "./extension-owner";
import { preferenceRows } from "./preference-pages";

type OwnerType = "installed_extension" | "extension_instance" | "device_extension";
interface SettingOwner {
  owner_type: OwnerType;
  owner_id: string;
  extension_id: string;
}
type SettingKey = SettingOwner & { key: string };
type Stored = { value: JsonValue; created_at: string };
const result = (row: CorePreferenceRow, owner: SettingOwner) => ({
  ...owner,
  key: row.key.slice("setting:".length),
  value_json: (row.value as Stored).value,
  created_at: (row.value as Stored).created_at,
  updated_at: row.updatedAt,
});

export const createSqliteExtensionSettingsAppService = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const owners = createSqliteExtensionOwners(db);
  const namespace = (input: SettingOwner) => {
    const extensionId = canonicalExtensionId(input.extension_id);
    if (input.owner_type === "device_extension") {
      if (canonicalExtensionId(input.owner_id) !== extensionId)
        throw new Error("Device setting owner differs from its extension");
      return { scope: "user", scopeId: extensionId, extensionId, sync: "device" as CorePreferenceSync };
    }
    if (input.owner_type === "installed_extension") {
      if (owners.resolveInstalled(input.owner_id)?.extensionId !== extensionId) return null;
      return { scope: "global", scopeId: extensionId, extensionId, sync: "personal" as CorePreferenceSync };
    }
    const owner = owners.resolveInstance(input.owner_id);
    return owner?.extensionId === extensionId
      ? {
          scope: "project",
          scopeId: owner.projectId,
          extensionId,
          projectId: owner.projectId,
          sync: "team" as CorePreferenceSync,
        }
      : null;
  };
  const keyFor = (input: SettingKey) => {
    const selected = namespace(input);
    return selected ? { ...selected, key: `setting:${input.key}` } : null;
  };
  return {
    async getValue(input: SettingKey) {
      const key = keyFor(input);
      const row = key ? await core.get(key) : null;
      return row ? result(row, input) : null;
    },
    async listValues(input: SettingOwner) {
      const selected = namespace(input);
      return selected ? (await preferenceRows(core, selected, "setting:")).map((row) => result(row, input)) : [];
    },
    async setValue(input: SettingKey & { value_json: unknown }) {
      const key = keyFor(input);
      if (!key) throw new Error("Extension setting owner not found");
      return core.withOwnerAdmission(key.extensionId, async () => {
        const previous = await core.get(key);
        const created_at = previous ? (previous.value as Stored).created_at : new Date().toISOString();
        const row = await core.set({ ...key, value: { value: input.value_json as JsonValue, created_at } });
        return result(row, input);
      });
    },
    async deleteValue(input: SettingKey) {
      const key = keyFor(input);
      return key ? !!(await core.remove(key)) : false;
    },
  };
};
