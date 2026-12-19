import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import type { CorePreferenceAdmission } from "./core-preferences";
import { createInstancePreferenceStore, type instancePreferenceResult } from "./instance-preferences";

interface SkillValue {
  enabled: boolean;
  display_name_override: string | null;
  description_override: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}
interface SkillInput {
  project_id: string;
  extension_instance_id: string;
  skill_key: string;
  enabled?: boolean;
  display_name_override?: string | null;
  description_override?: string | null;
  metadata_json?: Record<string, unknown>;
}
const result = (row: ReturnType<typeof instancePreferenceResult>) => {
  const { key, value, ...identity } = row;
  return { ...identity, ...(value as unknown as SkillValue), skill_key: key };
};
export const createSqliteExtensionSkillPreferencesAppService = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const store = createInstancePreferenceStore(db, core, "skill");
  return {
    list: async (projectId: string, instanceId?: string) => (await store.list(projectId, instanceId)).map(result),
    async get(projectId: string, instanceId: string, key: string) {
      const row = await store.get({ project_id: projectId, extension_instance_id: instanceId }, key);
      return row ? result(row) : null;
    },
    async set(input: SkillInput) {
      const { project_id, extension_instance_id, skill_key, ...values } = input;
      const patch = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as JsonObject;
      const row = await store.set(
        { project_id, extension_instance_id },
        skill_key,
        { enabled: true, display_name_override: null, description_override: null, metadata_json: {} },
        patch,
      );
      return result(row);
    },
    remove: (projectId: string, instanceId: string, key: string) =>
      store.remove({ project_id: projectId, extension_instance_id: instanceId }, key),
  };
};
