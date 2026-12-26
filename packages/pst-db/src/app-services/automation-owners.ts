import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { createSqlitePreferencesService } from "../sqlite-services/local-state";

export const createSqliteAutomationOwnersAppService = (db: SqliteDbClient) => {
  const device = createSqlitePreferencesService(db);
  return {
    getExtensionPrincipal: async ({ projectId, extensionId }: { projectId: string; extensionId: string }) => {
      const disabled = device.get({
        scope: "project",
        scope_id: projectId,
        extension_id: canonicalExtensionId(extensionId),
        key: "automation-disabled",
      });
      return {
        id: `extension:${extensionId}`,
        name: extensionId,
        created_by: "extension",
        disabled_at: disabled ? String(disabled.value) : null,
      };
    },
  };
};
