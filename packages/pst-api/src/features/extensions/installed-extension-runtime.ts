import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import type { createInstalledExtensionSourcesDBService } from "pst-db";
import { readAcceptedRevision, retainExtensionPreparation, stopUnownedExtensionPreparation } from "pst-extensions";
import { PreparationStoppedError } from "pst-extensions/preparation-client";
import { apiLogger } from "../../lib/logger";
import type { createExtensionService } from "../../services/extension-service";
import type { createProjectService } from "../../services/project-service";
import type { createWorkspaceService } from "../../services/workspace-service";
import type { HarnessRegistryService } from "../harnesses/harness-registry-service";
import type { EventBus } from "../sync/event-bus";
import { syncInstalledExtensionsForProjects } from "./default-extensions";
import { createEnabledWebviewSourceInspection } from "./enabled-webview-source-inspection";
import { runExtensionPreparation } from "./extension-preparation";
import { createExtensionRootWatcher } from "./extension-root-watcher";
import { hashExtensionSourceAsync, type LoadedExtensionSnapshot } from "./extension-runtime";
import { type CreateExtensionSourceWatcherInput, createExtensionSourceWatcher } from "./extension-source-watcher";
import { createExtensionWatchProcess, ExtensionWatchStopped } from "./extension-watch-process";
import { createExtensionWebviewBuildManager } from "./extension-webview-build-manager";
import { createHoistedDependencyWatcher } from "./hoisted-dependency-watcher";
import { EXTENSION_INSTALLING_MARKER, resolvePstHome } from "./install-extension-source";
import { installedSourceIssue } from "./live-source-health";
import type { ProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import { listRepoExtensionRoots, readyRepoExtensionFolder } from "./repo-extension-roots";
import { syncRepoExtensionsForProject } from "./repo-extensions";
import { createRuntimeCandidateInspection } from "./runtime-candidate-inspection";

// An installed source whose directory has been removed (project deleted/moved, extension
// uninstalled by hand) is a stale registration, not an error. Skip it so the watcher and the
// webview builder don't fail trying to watch/build a path that no longer exists.
export const selectExistingSources = <T extends { source_path: string }>(
  rows: T[],
  exists: (path: string) => boolean = existsSync,
) => rows.filter((row) => exists(row.source_path) && !exists(join(row.source_path, EXTENSION_INSTALLING_MARKER)));

interface InstalledExtensionRuntimeInput {
  extensionApiMode?: ExtensionApiMode;
  whenQuiet?: (run: () => void) => () => void;
  createRootWatcher?: typeof createExtensionRootWatcher;
  createSourceWatcher?: typeof createExtensionSourceWatcher;
  createWebviewBuildManager?: typeof createExtensionWebviewBuildManager;
  eventBus?: Pick<EventBus, "subscribe" | "emit">;
  extensionService: ReturnType<typeof createExtensionService>;
  harnessRegistry: HarnessRegistryService;
  installedExtensionSourcesService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
  projectRuntimeCatalog: ProjectExtensionRuntimeCatalog;
  projectService: ReturnType<typeof createProjectService>;
  provisionWorkspacesUsingSource: (sourcePath: string) => Promise<void>;
  workspaceService: ReturnType<typeof createWorkspaceService>;
  webviewBuilds: boolean;
}

const createInstalledPreparationOwner = () => {
  const releasePreparation = retainExtensionPreparation();
  const watchProcess = process.platform === "darwin" ? createExtensionWatchProcess() : undefined;
  let stopping = false;
  const reportFailure = (event: string, message: string) => (err: unknown, sourcePath?: string) => {
    if (stopping && (err instanceof PreparationStoppedError || err instanceof ExtensionWatchStopped)) return;
    apiLogger.error({ err, event, source_path: sourcePath }, message);
  };
  const reportError = reportFailure("extensions.webview_build.error", "Extension webview build manager failed");
  const stopPreparation = async () => {
    stopping = true;
    await Promise.all([releasePreparation(), watchProcess?.stop()]);
  };
  return { watchProcess, stopPreparation, reportError, reportFailure, stopping: () => stopping };
};

const userRoot = (input: InstalledExtensionRuntimeInput, userHome: string, userExtensionsRoot: string) => {
  const extensionApiMode = input.extensionApiMode ?? legacyExtensionApi;
  return {
    path: userExtensionsRoot,
    ownerRoot: userHome,
    sync: () =>
      syncInstalledExtensionsForProjects({
        extensionApiMode,
        extensionService: input.extensionService,
        extensionsRoot: userExtensionsRoot,
        projectService: input.projectService,
      }),
  };
};
export const createInstalledExtensionRuntime = (input: InstalledExtensionRuntimeInput) => {
  const extensionApiMode = input.extensionApiMode ?? legacyExtensionApi;
  const { watchProcess, stopPreparation, reportError, reportFailure, stopping } = createInstalledPreparationOwner();
  let disposing = false;
  const userHome = resolvePstHome({ env: process.env });
  const userExtensionsRoot = join(userHome, "extensions");
  const createRootWatcher = input.createRootWatcher ?? createExtensionRootWatcher;
  const createSourceWatcher = input.createSourceWatcher ?? createExtensionSourceWatcher;
  const createWebviewBuildManager = input.createWebviewBuildManager ?? createExtensionWebviewBuildManager;
  // Forward reference to refresh(): a repo root sync that marks sources missing must reconcile the
  // source watcher and webview builds, which are only wired together once all processes exist below.
  let triggerRuntimeRefresh: () => Promise<void> = async () => {};
  const userExtensionRootRegistration = userRoot(input, userHome, userExtensionsRoot);
  const listRepoExtensionRootRegistrations = async () => {
    const roots = await listRepoExtensionRoots({
      projectService: input.projectService,
      workspaceService: input.workspaceService,
    });

    return roots.map((root) => ({
      path: root.rootPath,
      ownerRoot: root.projects[0]!.repoPath,
      sync: async () => {
        let markedMissing = false;
        for (const project of root.projects) {
          // Setup registers restored sources as disabled before background discovery can load them.
          const workspace = await input.workspaceService.getDefault(project.projectId);
          if (readyRepoExtensionFolder(workspace) !== project.repoPath) continue;
          const result = await syncRepoExtensionsForProject({
            extensionApiMode,
            extensionService: input.extensionService,
            installedExtensionSourcesService: input.installedExtensionSourcesService,
            projectId: project.projectId,
            repoPath: project.repoPath,
          });
          if (result.newlyMissing.length > 0) markedMissing = true;
        }
        // Discovering a source already refreshes through onInstalledSourcesChanged; a removed folder
        // only updates source status directly, so refresh to drop stale source/webview tracking.
        if (markedMissing) await triggerRuntimeRefresh();
      },
    }));
  };

  const rootWatcher = createRootWatcher(
    {
      listExtensionRoots: async () => [userExtensionRootRegistration, ...(await listRepoExtensionRootRegistrations())],
      onError: reportFailure("extensions.root_watcher.error", "Extension root watcher failed"),
    },
    watchProcess,
  );
  // Project setup/adoption already provisions accepted content. An attachment
  // reconciles from that baseline so unchanged sources cannot reopen workspace
  // setup after creation returns; edits made before watching still differ.
  const provisionedSourceHashes = new Map<string, string>();
  const listExistingInstalledSources = async () => {
    const rows = selectExistingSources(await input.installedExtensionSourcesService.list());
    await Promise.all(
      rows.map(async (row) => {
        if (provisionedSourceHashes.has(row.source_path)) return;
        const baseline = (await readAcceptedRevision(row.source_path, extensionApiMode))?.sourceHash ?? row.source_hash;
        if (baseline && !provisionedSourceHashes.has(row.source_path))
          provisionedSourceHashes.set(row.source_path, baseline);
      }),
    );
    return rows;
  };
  const webviewSourceInspection = createEnabledWebviewSourceInspection(
    input.extensionService.hasEnabledProjectSource,
    extensionApiMode,
  );
  const webviewBuildManager: {
    dispose: () => void;
    refresh: (sourcePath?: string, reason?: "attachment") => Promise<void>;
    adopt: (sourcePath: string, validatedSource?: LoadedExtensionSnapshot) => Promise<void>;
    ensure: (installedExtensionId: string, webviewId?: string) => Promise<void>;
    reconcile: () => Promise<void>;
  } = input.webviewBuilds
    ? createWebviewBuildManager({
        extensionApiMode,
        listInstalledSources: listExistingInstalledSources,
        whenQuiet: input.whenQuiet,
        inspectSource: webviewSourceInspection.inspect,
        getInstalledSource: async (installedExtensionId) => {
          const row = await input.installedExtensionSourcesService.get(installedExtensionId);
          return row && (await input.extensionService.hasEnabledProjectSource(row.source_path))
            ? (selectExistingSources([row])[0] ?? null)
            : null;
        },
        reportBuildFailure: async (installedExtensionId, webviewId, error, expectedSource) => {
          // A snapshot serves each webview's built module URL, so a finished build — for
          // better or worse — changes what the snapshot must say.
          input.projectRuntimeCatalog.invalidate({ sourcePath: expectedSource.sourcePath, reason: "webviews_built" });
          const result = await input.extensionService.reportWebviewBuildFailure(
            installedExtensionId,
            webviewId,
            error,
            expectedSource,
          );
          return result.status;
        },
        reportPublication: async (installedExtensionId, publicationId, expectedSource) => {
          input.projectRuntimeCatalog.invalidate({ sourcePath: expectedSource.sourcePath, reason: "webviews_built" });
          return (
            await input.extensionService.reportWebviewPublication(installedExtensionId, publicationId, expectedSource)
          ).status;
        },
        reportBuildSuccess: async (installedExtensionId, webviewId, expectedSource) => {
          input.projectRuntimeCatalog.invalidate({ sourcePath: expectedSource.sourcePath, reason: "webviews_built" });
          const result = await input.extensionService.reportWebviewBuildSuccess(
            installedExtensionId,
            webviewId,
            expectedSource,
          );
          return result.status;
        },
        onError: reportError,
      })
    : {
        adopt: async () => {},
        dispose: () => {},
        ensure: async () => {},
        reconcile: async () => {},
        refresh: async () => {},
      };
  const reconcileWebviewsInBackground = () => {
    if (!input.webviewBuilds) return;
    // Publications and build outcomes invalidate their own source. A no-op check
    // must leave the project’s command catalog available to the first reader.
    void webviewBuildManager.reconcile().catch(reportError);
  };
  const candidateInspection = createRuntimeCandidateInspection({
    extensionApiMode,
    acceptedId: async (path) => (await readAcceptedRevision(path, extensionApiMode))?.id,
    isEligible: input.extensionService.hasEnabledProjectSource,
    onError: reportError,
  });
  const unsubscribeEnablement = input.eventBus?.subscribe((event) => {
    if (event.table === "extension_instances") {
      void candidateInspection.reconcile().catch(reportError);
      void webviewSourceInspection.reconcile().catch(reportError);
    }
  });
  // Provisioning can write into a watched folder, so unchanged content must not
  // provision again. A rejected callback leaves the previous baseline eligible.
  const provisionWhenSourceChanged = async (sourcePath: string, origin?: "attachment" | "edit") => {
    // The root watcher handles a removed folder.
    if (!existsSync(sourcePath)) return;
    // Background preparation can wait for enablement, which also needs source ownership.
    const sourceHash = await hashExtensionSourceAsync(sourcePath);
    const restored = await input.extensionService.reconcileRestoredSource(sourcePath, sourceHash);
    if (restored) input.eventBus?.emit("installed_extension_sources", "set", restored);
    const unchanged = provisionedSourceHashes.get(sourcePath) === sourceHash;
    if (!unchanged) {
      await input.provisionWorkspacesUsingSource(sourcePath);
      provisionedSourceHashes.set(sourcePath, sourceHash);
    }
    // Keep disabled sources watched for metadata, without executing their code.
    if (await input.extensionService.hasEnabledProjectSource(sourcePath))
      void candidateInspection.inspect(sourcePath, unchanged && origin === "attachment");
  };
  // Editing a watched folder rebuilds the assets of the extension the project already adopted. It
  // never re-reads contributions from disk: adopting new source is an explicit act. Skill files
  // are read from disk, so the edit also re-provisions workspaces to keep harness copies current.
  const refreshFrontend = (sourcePath: string, reason?: "attachment") => {
    candidateInspection.cancel(sourcePath);
    return webviewBuildManager.refresh(sourcePath, reason);
  };
  const health = watchSourceHealth(input, listExistingInstalledSources, provisionWhenSourceChanged, reportError);
  const sourceWatcher = createSourceWatcher(
    {
      listInstalledSources: health.listInstalledSources,
      extensionApiMode,
      onSourceChanged: (sourcePath) => refreshFrontend(sourcePath),
      onSourceAttached: (sourcePath) => refreshFrontend(sourcePath, "attachment"),
      afterSourceChanged: health.afterSourceChanged,
      onError: reportFailure("extensions.source_watcher.error", "Extension watcher failed"),
    },
    watchProcess,
  );

  const refreshWatchers = async () => {
    try {
      await (await rootWatcher).refresh();
      await (await sourceWatcher).refresh();
    } catch (error) {
      // Shutdown cancels native registration, including refreshes started by the last workspace event.
      if (!(error instanceof ExtensionWatchStopped)) throw error;
    }
  };

  const refresh = async (sourcePath?: string, validatedSource?: LoadedExtensionSnapshot) => {
    await candidateInspection.reconcile();
    await webviewSourceInspection.reconcile();
    if (sourcePath) {
      // A single changed source invalidates only the projects that use it.
      input.projectRuntimeCatalog.invalidate({
        sourcePath,
        reason: validatedSource ? "source_reloaded" : "source_changed",
      });
      // Watch setup is background reconciliation, independent of publishing a
      // prepared tool. A suspended watcher must not hold adoption or its caller.
      void sourceWatcher.then((watcher) => watcher.adopt(sourcePath)).catch(reportError);
      await webviewBuildManager.adopt(sourcePath, validatedSource);
      // A snapshot serves the module URL of each built webview bundle, so a snapshot
      // read between the source change and the finished build would cache the previous
      // bundle. The build is part of what the snapshot describes: invalidate again.
      input.projectRuntimeCatalog.invalidate({ sourcePath, reason: "webviews_built" });
      return;
    }
    input.projectRuntimeCatalog.invalidate({ reason: "runtime_refresh" });
    void refreshWatchers().catch(reportError);
    reconcileWebviewsInBackground();
  };
  triggerRuntimeRefresh = refresh;

  const maintain = () => {
    void candidateInspection.resume().catch(reportError);
    reconcileWebviewsInBackground();
    void runExtensionPreparation("runtime.maintain", {}, { priority: "background" }).catch(reportError);
  };
  let cancelMaintenance: (() => void) | undefined;
  // Each constructor registers its initial snapshot. Changes during registration
  // enqueue their own refresh. The first offline request can use accepted code
  // as soon as the watchers are attached.
  const ready = Promise.all([rootWatcher, sourceWatcher]).then(() => {
    if (disposing || stopping()) return;
    if (input.whenQuiet) cancelMaintenance = input.whenQuiet(maintain);
    else maintain();
  });

  return {
    ready,
    stopPreparation,
    dispose: async () => {
      disposing = true;
      cancelMaintenance?.();
      unsubscribeEnablement?.();
      await candidateInspection.dispose();
      await webviewSourceInspection.dispose();
      await stopPreparation();
      webviewBuildManager.dispose();
      await ready.catch(() => {});
      for (const result of await Promise.allSettled([rootWatcher, sourceWatcher])) {
        if (result.status === "fulfilled") await result.value.dispose();
      }
      await health.dispose();
      await stopUnownedExtensionPreparation();
    },
    ensureWebviews: webviewBuildManager.ensure,
    refresh,
    refreshWatchers,
  };
};

// Dependency notifications can repeat the source hash. Compare health even
// when no page has been opened and the frontend manager has nothing to do.
const checkHealth = async (input: Parameters<typeof createInstalledExtensionRuntime>[0], sourcePath: string) => {
  if (!input.eventBus) return;
  const row = await input.installedExtensionSourcesService.getBySourcePath(sourcePath);
  if (!row) return;
  const projects = await input.extensionService.installedSourceProjectIds(row.id);
  const affected = projects
    .map((id) => input.projectRuntimeCatalog.readPublishedSnapshot(id))
    .filter((snapshot) => snapshot?.enabledSources.some((source) => source.installedSource.id === row.id));
  // The candidate may have already sampled health while waiting to publish.
  const loading = projects.flatMap((id) => input.projectRuntimeCatalog.loadingHealth(id, sourcePath));
  if (!loading.length && !affected.length) return;
  const issue = await installedSourceIssue(sourcePath, input.extensionApiMode);
  if (
    loading.every((sample) => sample.message === issue?.message) &&
    affected.every(
      (snapshot) =>
        snapshot?.runtime.diagnostics.find((d) => d.metadata?.liveSourcePath === sourcePath)?.message ===
        issue?.message,
    )
  )
    return;
  input.projectRuntimeCatalog.invalidate({ sourcePath, reason: "source_changed" });
  // Publish a new row version to the existing catalog feed without changing adoption or build state.
  const current = await input.installedExtensionSourcesService.updateLoadStateIfUnchanged(row.id, row.updated_at, {});
  if (current) input.eventBus.emit("installed_extension_sources", "set", current);
};

const watchSourceHealth = (
  input: Parameters<typeof createInstalledExtensionRuntime>[0],
  list: CreateExtensionSourceWatcherInput["listInstalledSources"],
  provision: (path: string, origin?: "attachment" | "edit") => Promise<void>,
  reportError: (error: unknown) => void,
) => {
  const hoisted = createHoistedDependencyWatcher((path) => checkHealth(input, path), reportError);
  return {
    listInstalledSources: async () => {
      const rows = await list();
      hoisted.refresh(rows.map((row) => row.source_path));
      return rows;
    },
    afterSourceChanged: async (path: string, origin?: "attachment" | "edit") => {
      if (!existsSync(path)) return;
      await checkHealth(input, path);
      await provision(path, origin);
    },
    dispose: hoisted.dispose,
  };
};
