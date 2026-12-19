import type { createProjectInfoDBService } from "pstdio-db";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";

/** Legacy document methods never become part of the Records app service port. */
export const legacyProjectInfo = (deps: Pick<ExtensionsRouteDeps, "extensionApiMode" | "projectInfoService">) => {
  if (deps.extensionApiMode.storage !== "legacy")
    throw new Error("Legacy project information is unavailable in Records mode");
  const service = deps.projectInfoService as Partial<ReturnType<typeof createProjectInfoDBService>>;
  if (!service.documentStore || typeof service.merge !== "function" || typeof service.watchChanges !== "function")
    throw new Error("The legacy project-information provider is missing");
  return service as ReturnType<typeof createProjectInfoDBService>;
};
