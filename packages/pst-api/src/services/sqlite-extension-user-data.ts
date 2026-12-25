import type { createSqliteAppLocalServices } from "../sqlite-app-local-services";
import type { createAppRecordsServices } from "./records/service";

export const createSqliteExtensionUserData = (
  app: ReturnType<typeof createSqliteAppLocalServices>,
  manager: ReturnType<typeof createAppRecordsServices>,
) => {
  const preferences = manager.core.preferences;
  const data = manager.extensionData;
  const { extensionOwners: owners, extensionFilesDBService: files } = app;
  return {
    async hasUserData(instanceId: string) {
      const owner = owners.resolveInstance(instanceId);
      if (!owner) return false;
      const { projectId, extensionId } = owner;
      if (files.ownedIds(projectId, extensionId, 1).length) return true;
      if (await data.has({ projectId, ownerId: extensionId })) return true;
      let after: string | undefined;
      do {
        const page = await preferences.queryProject({ ...owner, limit: 100, after });
        if (page.rows.some((row) => row.key !== "automation-disabled")) return true;
        after = page.next ?? undefined;
      } while (after);
      return false;
    },
    async deleteForInstance(instanceId: string) {
      const owner = owners.resolveInstance(instanceId);
      if (!owner) throw new Error("Unknown extension instance");
      const { projectId, extensionId } = owner;
      // All provider copies share canonical preferences, records and files.
      if (owners.hasOtherProvider(instanceId))
        return { boardViews: [], boardDefaults: [], files: [], clearedOwner: null };
      const check = () => {
        if (
          owners.resolveInstance(instanceId, projectId)?.extensionId !== extensionId ||
          owners.hasOtherProvider(instanceId)
        )
          throw new Error("Extension providers changed during removal");
      };
      return preferences.withOwnerAdmission(extensionId, async () => {
        await data.clear({ projectId, ownerId: extensionId }, check);
        let after: string | undefined;
        do {
          const page = await preferences.queryProject({ ...owner, limit: 100, after });
          for (const row of page.rows) {
            check();
            // The credential owner retires secrets after the instance is removed.
            // Removing and reinstalling a provider must not re-enable disabled automations.
            if (row.key === "automation-disabled" || row.key.startsWith("connection:")) continue;
            await preferences.remove({ ...owner, scope: row.scope, scopeId: row.scopeId, key: row.key });
          }
          after = page.next ?? undefined;
        } while (after);
        check();
        return {
          boardViews: [],
          boardDefaults: [],
          files: files.ownedIds(projectId, extensionId),
          clearedOwner: { workbenchId: projectId, extensionId },
        };
      });
    },
  };
};
