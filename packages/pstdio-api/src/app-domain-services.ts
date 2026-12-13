import { createHash } from "node:crypto";
import { join } from "node:path";
import { historicalExtensionId } from "pstdio-api-contracts/extension-host";
import { resourceEvents, viewDataEvents, workspaceEvents } from "pstdio-api-contracts/extension-kernel";
import { createAssetBytesStorage, createFilesStorageService } from "pstdio-storage";
import type { createAppDatabaseServices } from "./app-database";
import type { RouteDeps } from "./features/deps";
import { validateLegacyAnchors } from "./features/extensions/command-environment/resource-link-policy";
import { fireExtensionEventAsync } from "./features/extensions/extension-event-runtime";
import { createExtensionSettingsService } from "./features/extensions/extension-settings-service";
import { selectPublicationSource } from "./features/extensions/publication/prepare-activation";
import { createPublicationStorageAccess } from "./features/extensions/publication/storage-access";
import { createSessionInstructionFiles } from "./features/sessions/session-instruction-files";
import type { EventBus } from "./features/sync/event-bus";
import { createWorkspaceMergeReceipts } from "./features/workspaces/workspace-merge-receipts";
import { createAssetTransferService } from "./services/asset-transfer-service";
import { createExtensionAutomationPreferencesService } from "./services/extension-automation-preferences-service";
import { createExtensionFileService } from "./services/extension-file-service";
import { createFileService } from "./services/file-service";
import { createNotificationService } from "./services/notification-service";
import { createPersonalHistoryService } from "./services/personal-history/service";
import { createProjectService } from "./services/project-service";
import type { createProjectWork } from "./services/project-work";
import { createSettingsService } from "./services/settings-service";
import { createSyncService } from "./services/sync-service";
import { createWorkspaceService, type WorkspaceServiceDeps } from "./services/workspace-service";
import { createWorkspaceSessionService } from "./services/workspace-session-service";

export const createAppSettingsService = async (input: Parameters<typeof createSettingsService>[0]) => {
  await input.settingsDb.get();
  return createSettingsService(input);
};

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
  const filesStorageService = createFilesStorageService(storageRoot);

  const syncService = createSyncService({
    db,
    personalState: () => input.getCommandDeps().personalHistoryService.fullState(),
  });
  const projectService = createProjectService({
    projectsDBService: dbs.projectsDBService,
    syncService,
    eventBus,
    work: input.projectWork,
  });
  const fileService = createFileService({
    filesDBService: dbs.filesDBService,
    filesStorageService,
    eventBus,
    projectWork: projectService.work,
    removeOwnedBytes: filesStorageService.removeProject,
  });
  const assetTransferService = createAssetTransferService({
    transfers: dbs.assetTransfersDBService,
    bytes: createAssetBytesStorage(storageRoot, historicalExtensionId),
    projectWork: projectService.work,
    instructionRemovals: {
      root: join(
        storageRoot,
        "instruction-asset-removals",
        createHash("sha256").update(dbs.filesDBService.authority).digest("hex"),
      ),
      projectExists: async (id) => Boolean(await dbs.projectsDBService.get(id)),
    },
  });

  const workspaceService = createWorkspaceService({
    maintenancePath: join(storageRoot, "workspace-maintenance"),
    withLocalRoot: input.withLocalWorkspaceRoot,
    workspacesDb: dbs.workspacesDBService,
    sessionsDb: dbs.sessionsDBService,
    eventBus,
    onCreated: (workspace) =>
      fireExtensionEventAsync(
        input.getCommandDeps(),
        workspace.project_id,
        workspaceEvents.created,
        { workspace },
        workspace,
      ),
    onDeleted: (workspace) =>
      fireExtensionEventAsync(
        input.getCommandDeps(),
        workspace.project_id,
        workspaceEvents.deleted,
        { workspace },
        workspace,
      ),
    validateCreatedAnchors: (source, anchors) => validateLegacyAnchors(input.getCommandDeps(), source, anchors),
  });
  return {
    extensionAutomationPreferencesService: createExtensionAutomationPreferencesService({
      db: dbs.extensionAutomationPreferencesDBService,
      eventBus,
    }),
    fileService,
    workspaceMergeReceipts: createWorkspaceMergeReceipts(storageRoot),
    assetTransferService,
    sessionInstructionFiles: createSessionInstructionFiles(
      join(storageRoot, "session-instructions"),
      assetTransferService,
      workspaceService.getDefault,
    ),
    projectService,
    extensionFileService: createExtensionFileService({
      beforeWrite: async (file) => {
        const deps = input.getCommandDeps();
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
      },
      extensionFilesDBService: dbs.extensionFilesDBService,
      extensionInstancesDBService: dbs.extensionInstancesDBService,
      fileService,
      assetTransferService,
      installedExtensionSourcesDBService: dbs.installedExtensionSourcesDBService,
      extensionStorageService: dbs.extensionStorageDBService,
    }),
    syncService,
    notificationService: createNotificationService({
      notificationsDb: dbs.notificationsDBService,
      activityEventsService: dbs.activityEventsDBService,
      eventBus,
    }),
    extensionSettingsService: createExtensionSettingsService({
      extensionSettingsDBService: dbs.extensionSettingsDBService,
      onChanged: async (context, definition) => {
        // Settings can change derived catalog entries, such as setup visibility.
        // Device/global owners affect every project; instance owners affect one.
        const instance =
          definition.scope === "project"
            ? await dbs.extensionInstancesDBService.get(context.extensionInstanceId)
            : undefined;
        eventBus.emit("extension_events", "set", {
          id: crypto.randomUUID(),
          eventId: viewDataEvents.extensionCatalogChanged.id,
          ...(instance && { projectId: instance.scope_id }),
        });
      },
    }),
    workspaceSessionService: createWorkspaceSessionService({
      workspaceSessionsDBService: dbs.workspaceSessionsDBService,
      maintenance: workspaceService.maintenance,
      eventBus,
    }),
    workspaceService,
  };
};

export const createAppPersonalHistory = (
  storage: RouteDeps["extensionStorageService"],
  input: Omit<Parameters<typeof createPersonalHistoryService>[0], "documents" | "index" | "logStreams">,
) =>
  createPersonalHistoryService({
    ...input,
    documents: storage.documents,
    index: storage.personalHistoryIndex,
    logStreams: storage.logs,
  });
