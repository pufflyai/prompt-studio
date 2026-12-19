import type { SqliteDbClient } from "../db/connection.sqlite";
import type { CorePreferenceAdmission } from "./core-preferences";
import { createInstancePreferenceStore, type instancePreferenceResult } from "./instance-preferences";

interface AutomationValue {
  enabled: boolean;
  created_at: string;
}
interface AutomationInput {
  project_id: string;
  extension_instance_id: string;
  automation_id: string;
  enabled: boolean;
}
const result = (row: ReturnType<typeof instancePreferenceResult>) => {
  const { key, value, ...identity } = row;
  return { ...identity, ...(value as unknown as AutomationValue), automation_id: key };
};
export const createSqliteExtensionAutomationPreferencesAppService = (
  db: SqliteDbClient,
  core: CorePreferenceAdmission,
) => {
  const store = createInstancePreferenceStore(db, core, "automation");
  return {
    list: async (projectId: string, instanceId?: string) => (await store.list(projectId, instanceId)).map(result),
    async get(projectId: string, instanceId: string, key: string) {
      const row = await store.get({ project_id: projectId, extension_instance_id: instanceId }, key);
      return row ? result(row) : null;
    },
    set: async (input: AutomationInput) =>
      result(await store.set(input, input.automation_id, {}, { enabled: input.enabled })),
    remove: (projectId: string, instanceId: string, key: string) =>
      store.remove({ project_id: projectId, extension_instance_id: instanceId }, key),
  };
};
