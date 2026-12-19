import { apiLogger } from "../../lib/logger";
import type { createExtensionService } from "../../services/extension-service";
import { ExtensionUpgradeUnavailableError } from "../../services/extension-upgrade-unavailable-error";
import { settlePreparedInstall } from "./extension-install-transaction";
import type { InstalledExtensionSource } from "./install-extension-source-types";

export type PackMemberInstaller = (
  projectId: string,
  pack: { id: string; extensionPack: readonly string[] },
) => Promise<void>;

export const installUpgradedPackMembers = async (
  projectIds: readonly string[],
  installed: Pick<InstalledExtensionSource, "metadata" | "installation">,
  install?: PackMemberInstaller,
) => {
  const members = installed.metadata.extensionPack;
  if (!members) return;
  try {
    if (!install) throw new ExtensionUpgradeUnavailableError("Pack installation is unavailable.");
    for (const projectId of new Set(projectIds))
      await install(projectId, { id: installed.metadata.id, extensionPack: members });
  } catch (error) {
    if (installed.installation)
      await settlePreparedInstall(installed.installation, false).catch((err) =>
        apiLogger.error(
          { err, event: "extension.pack.cleanup_failed", extensionId: installed.metadata.id },
          "Pack upgrade cleanup failed",
        ),
      );
    throw error;
  }
};

export const enabledPackProjectIds = async (
  service: Pick<
    ReturnType<typeof createExtensionService>,
    "installedSourceProjectIds" | "listProjectExtensionInstances"
  >,
  sourceId: string,
) => {
  const projects = await service.installedSourceProjectIds(sourceId);
  const enabled = await Promise.all(
    projects.map(async (projectId) =>
      (await service.listProjectExtensionInstances(projectId)).some(
        ({ instance, installedSource }) => installedSource.id === sourceId && instance.enabled,
      )
        ? projectId
        : null,
    ),
  );
  return enabled.filter((id): id is string => id !== null);
};
