import { rm } from "node:fs/promises";
import { join } from "node:path";
import { accountEvents } from "pst-api-contracts/extension-kernel";
import type { AppConfig } from "../../app-config";
import type { RouteDeps } from "../../features/deps";
import { fireExtensionEventAsync } from "../../features/extensions/extension-event-runtime";
import { exportManagedPackage } from "../../features/extensions/publication/managed-package-source";
import { startManagedProjectUpdates } from "../../features/extensions/publication/managed-reconciliation";
import { legacyStorage } from "../../features/legacy-storage";
import { prepareChosenProjectFolder } from "../../features/projects/chosen-project-folder";
import { evictProjectCopy, summarizeProjectCopyCleanup } from "../../features/projects/cleanup-project";
import { recoverCloudProject } from "../../features/projects/cloud-project-recovery";
import { openProject } from "../../features/projects/open-project";
import { apiLogger } from "../../lib/logger";
import { connectAppRelay } from "../relay/runtime";
import { createNativeAccount, nativeAccountFile } from "./native-account";
import { createProjectSyncEvents } from "./project-sync-events";
import { startRecoveryCapture } from "./recovery-capture";
import { createStatusEvents } from "./status-events";

export const createAppAccount = (
  config: AppConfig,
  environment: RouteDeps["environmentService"],
  projects: RouteDeps["projectService"],
  workspaces: Pick<RouteDeps["workspaceService"], "listLocalRoots">,
) => {
  const accountService = createNativeAccount({
    file: nativeAccountFile(config.database.path, config.storage.root, config.accountFile),
    environment,
    projects,
    workspaceRoots: workspaces.listLocalRoots,
  });
  // Folder copies were removed; their encrypted caches from earlier versions would otherwise stay on disk.
  void rm(join(config.storage.root, "folder-recovery"), { recursive: true, force: true }).catch(() => {});
  let stopEvents = () => {};
  let stopRecovery = async () => {};
  let stopAccount = () => {};
  const connectAccountRelay = <T extends { deps: RouteDeps; close: () => Promise<void> }>(app: T) => {
    const managedUpdates = startManagedProjectUpdates(app.deps);
    accountService.connectManagedPackageSource((projectId, instanceId) =>
      exportManagedPackage(app.deps, projectId, instanceId),
    );
    const accountEventsOwner = createStatusEvents({
      // A signed-out deployment switch leaves the public account status unchanged.
      // Compare the selection privately and keep the existing event payload.
      status: async () => ({
        status: await accountService.status(),
        managerOrigin: await accountService.deployment.status().then(
          (selection) => selection.managerOrigin,
          () => null,
        ),
      }),
      publish: async (_id, { status }) => {
        // Account identity is runtime-wide, including when there are no local projects.
        app.deps.eventBus.emit("extension_events", "set", {
          id: crypto.randomUUID(),
          eventId: accountEvents.changed.id,
        });
        for (const project of await projects.list())
          fireExtensionEventAsync(app.deps, project.id, accountEvents.changed, status, undefined, undefined, {
            broadcast: false,
          });
      },
    });
    const syncEvents = createProjectSyncEvents({
      status: (projectId) => accountService.projectSyncStatus(projectId),
      publish: (projectId, status) => {
        app.deps.eventBus.emit("extension_events", "set", {
          id: crypto.randomUUID(),
          projectId,
          eventId: accountEvents.projectSyncChanged.id,
        });
        fireExtensionEventAsync(
          app.deps,
          projectId,
          accountEvents.projectSyncChanged,
          { ...status, projectId },
          undefined,
          undefined,
          { broadcast: false },
        );
      },
    });
    return connectAppRelay(
      {
        ...app,
        close: async () => {
          stopAccount();
          await managedUpdates.close();
          await stopRecovery();
          stopEvents();
          await accountEventsOwner.close();
          await syncEvents.close();
          await app.close();
        },
      },
      {
        // A rejected renewal means this device or project left the account; refreshing finds out which.
        denied: () => void accountService.refresh(),
        statusChanged: (projectId) => {
          void syncEvents.changed(projectId);
          void accountService
            .prepareDownloadedProject(projectId)
            .catch((error) =>
              apiLogger.warn(
                { event: "account.download.folder_failed", projectId, error },
                "Cloud download finished but its local folder needs attention",
              ),
            );
        },
        ready: async (relay) => {
          await accountEventsOwner.changed("account");
          stopAccount = accountService.watch(() => {
            void accountEventsOwner.changed("account");
            void managedUpdates.changed();
          });
          // A project created or bound here may already be a cloud project of this account.
          stopEvents = app.deps.eventBus.subscribe((event) => {
            if (event.table === "projects") void accountService.refresh();
          });
          let cloudProjects: string[] = [];
          const points =
            app.deps.extensionApiMode.storage === "records"
              ? app.deps.recordsRecovery
              : legacyStorage(app.deps).recovery;
          if (!points) throw new Error("Missing Records recovery service");
          const recovery = startRecoveryCapture({
            recovery: points,
            // A first point waits for the first full download, so it never holds a partial project.
            projects: async () => {
              const ready: string[] = [];
              for (const id of cloudProjects)
                if ((await accountService.projectSyncStatus(id)).offlineReady) ready.push(id);
              return ready;
            },
          });
          stopRecovery = recovery.close;
          accountService.connectProjectCopies({
            inspect: (id) => summarizeProjectCopyCleanup(app.deps, id),
            prepareFolder: (id, folder) =>
              folder ? prepareChosenProjectFolder(app.deps, id, folder) : openProject(app.deps, id),
            freeze: projects.work.freeze,
            suspend: projects.work.suspend,
            hide: (id) => {
              projects.work.hide(id);
            },
            release: (id) => {
              recovery.release(id);
              projects.work.release(id);
            },
            drain: async (id) => {
              await recovery.suspend(id);
              await app.deps.automationService.cancelProjectRuns(id);
              await projects.work.drain(id);
            },
            detach: (id) => relay.withdraw(id),
            cleanup: async (copy) => {
              const id = copy.projectId;
              await recovery.suspend(id);
              await projects.work.closeResources(id);
              await app.deps.nativeDocuments.withdrawProject(id);
              await app.deps.automationService.cancelProjectRuns(id);
              const active = (await app.deps.sessionService.listActive()).filter(
                (session) => session.project_id === id,
              );
              const queued = await app.deps.sessionService.list(id, { status: "queued", includeArchived: true });
              for (const session of [...active, ...queued]) await app.deps.sessionService.cancel(session.id);
              await app.deps.personalHistoryService.logs.removeProject({
                ...copy,
                accountId: copy.userId ?? copy.accountId,
              });
              await evictProjectCopy(app.deps, id);
            },
          });
          accountService.start(
            async (connections) => {
              cloudProjects = connections.map((connection) => connection.workbenchId);
              await relay.update(connections);
              // Signing in or out, or a membership change, can change any project's state, including
              // projects that never synced: they move between local and offline.
              for (const project of await projects.list()) {
                void syncEvents.changed(project.id);
                void accountService.prepareDownloadedProject(project.id).catch(() => {});
              }
            },
            relay.status,
            (connection, signal, created) => recoverCloudProject(app.deps, connection, signal, created),
            relay.retry,
            relay.call,
            "continueProjectSync" in relay ? undefined : legacyStorage(app.deps).cloudReturn,
            "continueProjectSync" in relay ? relay.continueProjectSync : undefined,
          );
          const { environmentId } = await environment.get();
          void accountService.resumeLocalRemovals(environmentId, (projectId, error) =>
            apiLogger.warn(
              { event: "account.local_removal.interrupted", projectId, error },
              "Project removal needs a retry",
            ),
          );
        },
      },
    );
  };
  return { accountService, connectAccountRelay };
};
