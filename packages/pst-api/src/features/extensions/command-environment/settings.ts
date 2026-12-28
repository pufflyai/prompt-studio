import {
  type CommandRunnerEnvironment,
  createReadBoundary,
  type RuntimeExtensionSettingRecord,
  toSettingDefinitionRecord,
} from "pst-extensions";
import type { ExtensionsRouteDeps } from "../deps";

export const createSettingsApi = (
  deps: Pick<ExtensionsRouteDeps, "extensionSettingsService">,
  input: {
    extensionId: string;
    extensionInstanceId: string;
    installedExtensionId: string;
    signal?: AbortSignal;
    settings?: RuntimeExtensionSettingRecord[];
  },
): CommandRunnerEnvironment["settings"] => {
  const context = {
    extensionId: input.extensionId,
    extensionInstanceId: input.extensionInstanceId,
    installedExtensionId: input.installedExtensionId,
    definitions: (input.settings ?? []).map(toSettingDefinitionRecord),
  };

  return {
    async all() {
      const records = await createReadBoundary(input.signal)(() => deps.extensionSettingsService.list(context));
      return Object.fromEntries(records.map((record) => [record.key, record.value]));
    },
    async get(key) {
      const record = await createReadBoundary(input.signal)(() =>
        deps.extensionSettingsService.get(context, String(key)),
      );
      return record.value as never;
    },
    async set(key, value) {
      await deps.extensionSettingsService.set(context, String(key), value);
    },
    async delete(key) {
      await deps.extensionSettingsService.delete(context, String(key));
    },
  };
};
