import { type ExtensionConnectionServiceDeps, toConnectionRecord } from "./extension-connection-service-types";
import { matchesConnectionOrigin } from "./extension-connection-transport";

export const createExtensionConnectionListService = (deps: ExtensionConnectionServiceDeps) => ({
  async list(projectId: string) {
    const rows = [
      ...(await deps.connectionsDBService.listByProject(projectId)),
      ...(await deps.connectionsDBService.listGlobal()),
    ];
    const visible = await Promise.all(
      rows.map(async (row) => {
        const definition = await deps.getContribution({
          projectId,
          extensionId: row.extension_id,
          connectionId: row.contribution_id,
        });
        if (!definition || (definition.scope === "global") !== (row.project_id === null)) return null;
        const record = toConnectionRecord(row);
        if (matchesConnectionOrigin(definition, row.base_url)) return record;
        return row.project_id === null ? null : { ...record, configured: false, lastCheck: null };
      }),
    );
    return visible.filter((row) => row !== null);
  },
  listSavedSignIns: deps.connectionsDBService.listSavedSignIns,
});
