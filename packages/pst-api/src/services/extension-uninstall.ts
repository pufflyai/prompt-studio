import { boardDefaultSyncRow, boardViewSyncRow } from "pst-api-contracts";
import type {
  createExtensionInstancesDBService,
  createExtensionStorageDBService,
  createExtensionUserDataDBService,
  createInstalledExtensionSourcesDBService,
} from "pst-db";
import { runExtensionPreparation } from "../features/extensions/extension-preparation";
import type { EventBus } from "../features/sync/event-bus";
import type { createAssetTransferService } from "./asset-transfer-service";
import type { createFileService } from "./file-service";

type LegacyData = ReturnType<typeof createExtensionUserDataDBService>;
type Removed = Awaited<ReturnType<LegacyData["deleteForInstance"]>>;
export type ExtensionUserDataService = {
  hasUserData: LegacyData["hasUserData"];
  deleteForInstance(id: string): Promise<Omit<Removed, "files"> & { files: { id: string }[] }>;
};

type UninstallProjectExtensionDeps = {
  extensionInstancesService: ReturnType<typeof createExtensionInstancesDBService>;
  installedExtensionSourcesService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
  removeWithCredentials?: (projectId: string, extensionId: string, remove: () => Promise<void>) => Promise<void>;
  extensionUserDataService: ExtensionUserDataService;
  recovery: Pick<ReturnType<typeof createExtensionStorageDBService>["recovery"], "exclusive">;
  eventBus?: EventBus;
  assetTransferService?: Pick<ReturnType<typeof createAssetTransferService>, "purgeOwner">;
  fileService?: Pick<ReturnType<typeof createFileService>, "remove" | "recoverRemovals">;
  notifyInstalledSourcesChanged: (sourcePath?: string) => Promise<void>;
};

type UninstallProjectExtensionInput = {
  instanceId: string;
  projectId: string;
  deleteUserData?: boolean;
};

const deleteInstanceData = async (
  deps: UninstallProjectExtensionDeps,
  instance: { id: string; scope_id: string },
  owner: string,
  removeInstance: () => Promise<void>,
) => {
  // A restore running at the same time would write the deleted records back.
  await deps.recovery.exclusive(instance.scope_id, async () => {
    let clearedOwner = false;
    const finish = () =>
      clearedOwner && deps.removeWithCredentials
        ? deps.removeWithCredentials(instance.scope_id, owner, removeInstance)
        : removeInstance();
    const clear = async () => {
      await deps.fileService?.recoverRemovals({ projectId: instance.scope_id, owner });
      const deleted = await deps.extensionUserDataService.deleteForInstance(instance.id);
      for (const row of deleted.boardViews) deps.eventBus?.emit("board_views", "delete", boardViewSyncRow(row));
      for (const row of deleted.boardDefaults)
        deps.eventBus?.emit("board_default_views", "delete", boardDefaultSyncRow(row));
      if (deleted.files.length && !deps.fileService) throw new Error("Owned file cleanup service is unavailable.");
      for (const file of deleted.files) await deps.fileService!.remove(file.id);
      clearedOwner = Boolean(deleted.clearedOwner);
      return clearedOwner;
    };
    if (deps.assetTransferService)
      await deps.assetTransferService.purgeOwner({ workbenchId: instance.scope_id, extensionId: owner }, clear, finish);
    else {
      await clear();
      await finish();
    }
  });
};

export const uninstallProjectExtension = async (
  deps: UninstallProjectExtensionDeps,
  input: UninstallProjectExtensionInput,
) => {
  const instance = await deps.extensionInstancesService.get(input.instanceId);
  if (!instance) return null;
  if (instance.scope_type !== "project" || instance.scope_id !== input.projectId) return null;

  const installedSource = await deps.installedExtensionSourcesService.get(instance.installed_extension_id);
  if (!installedSource) return null;

  await runExtensionPreparation("source.remove", { sourcePath: installedSource.source_path });

  const instances = await deps.extensionInstancesService.list({ installed_extension_id: installedSource.id });
  let retainedData = false;
  for (const extensionInstance of instances) {
    if (extensionInstance.scope_type === "project")
      await deps.extensionInstancesService.recordProjectDefaultChoice(
        extensionInstance.scope_id,
        installedSource.extension_id,
      );
    const removeInstance = async () => {
      const removed = await deps.extensionInstancesService.remove(extensionInstance.id);
      if (removed) deps.eventBus?.emit("extension_instances", "delete", removed);
    };
    if (input.deleteUserData) {
      await deleteInstanceData(deps, extensionInstance, installedSource.extension_id, removeInstance);
      continue;
    }
    if (await deps.extensionUserDataService.hasUserData(extensionInstance.id)) {
      // Preserve user data: keep a disabled instance so a reinstall to the same path restores it.
      const disabled = await deps.extensionInstancesService.update(extensionInstance.id, { enabled: false });
      if (disabled) deps.eventBus?.emit("extension_instances", "set", disabled);
      retainedData = true;
      continue;
    }

    await removeInstance();
  }

  // A retained instance still references the installed source, so it can only be removed once no
  // instance keeps user data behind.
  if (!retainedData && (await deps.installedExtensionSourcesService.remove(installedSource.id))) {
    deps.eventBus?.emit("installed_extension_sources", "delete", { id: installedSource.id });
  }
  await deps.notifyInstalledSourcesChanged();

  return { instance, installedSource, retainedData };
};
