import { historicalExtensionId } from "pst-api-contracts/extension-host";
import { resourceEvents, workspaceEvents } from "pst-api-contracts/extension-kernel";
import { createAssetBytesStorage } from "pst-storage";
import type { createAppDatabaseServices } from "./app-database";
import { createAppLocalDomainServices } from "./app-local-domain-services";
import type { RouteDeps } from "./features/deps";
import { validateLegacyAnchors } from "./features/extensions/command-environment/resource-link-policy";
import { fireExtensionEventAsync } from "./features/extensions/extension-event-runtime";
import { selectPublicationSource } from "./features/extensions/publication/prepare-activation";
import { createPublicationStorageAccess } from "./features/extensions/publication/storage-access";
import type { LegacyStorage } from "./features/legacy-storage";
import type { EventBus } from "./features/sync/event-bus";
import { createAssetTransferService } from "./services/asset-transfer-service";
import { createExtensionFileService, type ExtensionFileServiceDeps } from "./services/extension-file-service";
import { createNotificationActivity } from "./services/notification-activity";
import { createPersonalHistoryService } from "./services/personal-history/service";
import type { createProjectWork } from "./services/project-work";
import { createSettingsService } from "./services/settings-service";
import { createSyncService } from "./services/sync-service";
import type { WorkspaceServiceDeps } from "./services/workspace-service";

export const createAppSettingsService = async (input: Parameters<typeof createSettingsService>[0]) => {
  await input.settingsDb.get();
  return createSettingsService(input);
};

export const createAppWorkspaceHooks = (
  getCommandDeps: () => RouteDeps,
  withLocalRoot?: WorkspaceServiceDeps["withLocalRoot"],
) =>
  ({
    withLocalRoot,
    onCreated: (workspace) =>
      fireExtensionEventAsync(
        getCommandDeps(),
        workspace.project_id,
        workspaceEvents.created,
        { workspace },
        workspace,
      ),
    onDeleted: (workspace) =>
      fireExtensionEventAsync(
        getCommandDeps(),
        workspace.project_id,
        workspaceEvents.deleted,
        { workspace },
        workspace,
      ),
    validateCreatedAnchors: (source, anchors) => validateLegacyAnchors(getCommandDeps(), source, anchors),
  }) satisfies Parameters<typeof createAppLocalDomainServices>[0]["workspaceHooks"];

export const createAppFileWritePolicy = (getCommandDeps: () => RouteDeps) =>
  (async (file) => {
    const deps = getCommandDeps();
    const records = await deps.extensionService.listProjectExtensionInstances(file.project_id);
    const record =
      records.find(({ instance }) => instance.id === file.extension_instance_id) ??
      selectPublicationSource(
        records.filter(({ installedSource }) => installedSource.extension_id === file.extension_instance_id),
      );
    if (record)
      await createPublicationStorageAccess(deps, {
        projectId: file.project_id,
        extensionId: record.installedSource.extension_id,
        extensionInstanceId: record.instance.id,
        source: record.installedSource,
      }).write();
  }) satisfies NonNullable<ExtensionFileServiceDeps["beforeWrite"]>;

export const createCoreDomainServices = (input: {
  getCommandDeps: () => RouteDeps;
  db: Parameters<typeof createAppDatabaseServices>[0];
  dbs: ReturnType<typeof createAppDatabaseServices>;
  eventBus: EventBus;
  storageRoot: string;
  projectWork?: ReturnType<typeof createProjectWork>;
  withLocalWorkspaceRoot?: WorkspaceServiceDeps["withLocalRoot"];
}) => {
  const { db, dbs, eventBus, storageRoot } = input;
  dbs.extensionResourceSequencesDBService.watch(({ projectId, ...payload }) =>
    fireExtensionEventAsync(input.getCommandDeps(), projectId, resourceEvents.renumbered, payload),
  );
  const syncService = createSyncService({
    db,
    personalState: () => input.getCommandDeps().personalHistoryService.fullState(),
  });
  const local = createAppLocalDomainServices({
    dbs,
    syncService,
    eventBus,
    storageRoot,
    projectWork: input.projectWork,
    onNotificationChanged: createNotificationActivity(dbs.activityEventsDBService),
    workspaceHooks: createAppWorkspaceHooks(input.getCommandDeps, input.withLocalWorkspaceRoot),
  });
  const { fileService, projectService } = local;
  const assetTransferService = createAssetTransferService({
    transfers: dbs.assetTransfersDBService,
    bytes: createAssetBytesStorage(storageRoot, historicalExtensionId),
    projectWork: projectService.work,
  });

  return {
    ...local,
    assetTransferService,
    projectService,
    extensionFileService: createExtensionFileService({
      beforeWrite: createAppFileWritePolicy(input.getCommandDeps),
      extensionFilesDBService: dbs.extensionFilesDBService,
      extensionInstancesDBService: dbs.extensionInstancesDBService,
      fileService,
      assetTransferService,
      installedExtensionSourcesDBService: dbs.installedExtensionSourcesDBService,
      extensionStorageService: dbs.extensionStorageDBService,
    }),
  };
};

export const createAppPersonalHistory = (
  storage: LegacyStorage,
  input: Omit<Parameters<typeof createPersonalHistoryService>[0], "documents" | "index" | "logStreams">,
) =>
  createPersonalHistoryService({
    ...input,
    documents: storage.documents,
    index: storage.personalHistoryIndex,
    logStreams: storage.logs,
  });
