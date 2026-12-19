import { join } from "node:path";
import { viewDataEvents } from "pstdio-api-contracts/extension-kernel";
import { createFilesStorageService } from "pstdio-storage";
import { createExtensionSettingsService } from "./features/extensions/extension-settings-service";
import type { EventBus } from "./features/sync/event-bus";
import { createWorkspaceMergeReceipts } from "./features/workspaces/workspace-merge-receipts";
import { createExtensionAutomationPreferencesService } from "./services/extension-automation-preferences-service";
import { createFileService } from "./services/file-service";
import { createNotificationService } from "./services/notification-service";
import { createProjectService } from "./services/project-service";
import type { createProjectWork } from "./services/project-work";
import type { createSyncService } from "./services/sync-service";
import { createWorkspaceService } from "./services/workspace-service";
import { createWorkspaceSessionService } from "./services/workspace-session-service";

/** Local execution owners consume actual provider ports, independently of extension storage. */
export const createAppLocalDomainServices = (input: {
  dbs: {
    projectsDBService: Parameters<typeof createProjectService>[0]["projectsDBService"];
    filesDBService: Parameters<typeof createFileService>[0]["filesDBService"];
    notificationsDBService: Parameters<typeof createNotificationService>[0]["notificationsDb"];
    workspacesDBService: Parameters<typeof createWorkspaceService>[0]["workspacesDb"];
    sessionsDBService: Parameters<typeof createWorkspaceService>[0]["sessionsDb"];
    workspaceSessionsDBService: Parameters<typeof createWorkspaceSessionService>[0]["workspaceSessionsDBService"];
    extensionAutomationPreferencesDBService: Parameters<typeof createExtensionAutomationPreferencesService>[0]["db"];
    extensionSettingsDBService: Parameters<typeof createExtensionSettingsService>[0]["extensionSettingsDBService"];
    extensionInstancesDBService: {
      get(id: string): Promise<{ scope_id: string | null } | null | undefined>;
    };
  };
  syncService: ReturnType<typeof createSyncService>;
  eventBus: EventBus;
  storageRoot: string;
  projectWork?: ReturnType<typeof createProjectWork>;
  onNotificationChanged?: Parameters<typeof createNotificationService>[0]["onChanged"];
  workspaceHooks: Pick<
    Parameters<typeof createWorkspaceService>[0],
    "onCreated" | "onDeleted" | "validateCreatedAnchors" | "withLocalRoot"
  >;
}) => {
  const { dbs, eventBus, storageRoot } = input;
  const filesStorageService = createFilesStorageService(storageRoot);
  const projectService = createProjectService({
    projectsDBService: dbs.projectsDBService,
    syncService: input.syncService,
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
  const workspaceService = createWorkspaceService({
    maintenancePath: join(storageRoot, "workspace-maintenance"),
    workspacesDb: dbs.workspacesDBService,
    sessionsDb: dbs.sessionsDBService,
    eventBus,
    ...input.workspaceHooks,
  });
  return {
    fileService,
    notificationService: createNotificationService({
      notificationsDb: dbs.notificationsDBService,
      eventBus,
      onChanged: input.onNotificationChanged,
    }),
    projectService,
    workspaceService,
    syncService: input.syncService,
    workspaceMergeReceipts: createWorkspaceMergeReceipts(storageRoot),
    extensionAutomationPreferencesService: createExtensionAutomationPreferencesService({
      db: dbs.extensionAutomationPreferencesDBService,
      eventBus,
    }),
    extensionSettingsService: createExtensionSettingsService({
      extensionSettingsDBService: dbs.extensionSettingsDBService,
      onChanged: async (context, definition) => {
        // Instance settings affect one project; device/global settings affect every catalog.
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
  };
};
