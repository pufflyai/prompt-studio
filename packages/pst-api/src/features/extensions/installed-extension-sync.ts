import { basename, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { getExtensionApiVersionError } from "pst-extensions";
import { PreparationUnavailableError } from "pst-extensions/preparation-client";
import {
  ProjectNotFoundError,
  type PruneProjectExtensionInstancesInput,
  type SyncInstalledSourceInput,
} from "../../services/extension-service";
import { isAccessDenied, isFolderDenied } from "../runtime/folder-access";
import { listExtensionSources } from "./discover-extension-sources";
import {
  type hashExtensionSource,
  hashExtensionSourceAsync,
  loadExtensionSource,
  readExtensionSourceMetadata,
} from "./extension-runtime";
import { resolvePstHome } from "./install-extension-source";

type InstalledExtensionDiscoveryDeps = {
  extensionApiMode?: ExtensionApiMode;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  extensionsRoot?: string;
  homedir?: () => string;
  loadExtension?: typeof loadExtensionSource;
  hashExtension?: typeof hashExtensionSource;
  onLoadFailure?: (failure: { error: unknown; installName: string; sourcePath: string }) => void;
};

type SyncInstalledExtensionsDeps = InstalledExtensionDiscoveryDeps & {
  extensionService: {
    pruneProjectExtensionInstances?: (input: PruneProjectExtensionInstancesInput) => Promise<PrunedExtensionInstance[]>;
    syncInstalledSourceForProject: (input: SyncInstalledSourceInput) => Promise<unknown>;
  };
  onProjectExtensionInstancesPruned?: (input: {
    projectId: string;
    pruned: PrunedExtensionInstance[];
  }) => Promise<void>;
  projectId: string;
};

type SyncInstalledExtensionsForProjectsDeps = InstalledExtensionDiscoveryDeps & {
  extensionService: {
    pruneProjectExtensionInstances?: (input: PruneProjectExtensionInstancesInput) => Promise<PrunedExtensionInstance[]>;
    syncInstalledSourceForProject: (input: SyncInstalledSourceInput) => Promise<unknown>;
  };
  onProjectExtensionInstancesPruned?: (input: {
    projectId: string;
    pruned: PrunedExtensionInstance[];
  }) => Promise<void>;
  projectService: {
    list: () => Promise<Array<{ id: string }>>;
  };
};

type DiscoveredInstalledExtension = Omit<SyncInstalledSourceInput, "projectId">;

export type SyncedInstalledExtension = {
  installName: string;
  sourceHash: string | null;
};

type PrunedExtensionInstance = {
  installedSource: { extension_id: string; manifest_json: unknown };
};

const discoverInstalledExtensions = async (deps: InstalledExtensionDiscoveryDeps) => {
  const root = deps.extensionsRoot ?? join(resolvePstHome({ env: deps.env, homedir: deps.homedir }), "extensions");
  const listing = await listExtensionSources(root);
  if (!listing.rootExists) return { discovered: [], presentSourcePaths: [], root, rootExists: false };

  const load = deps.loadExtension ?? loadExtensionSource;
  const extensionApiMode = deps.extensionApiMode ?? legacyExtensionApi;
  const hash = deps.hashExtension ?? hashExtensionSourceAsync;
  const discovered = new Array<DiscoveredInstalledExtension | undefined>(listing.paths.length);
  const denied = new Set<string>();
  let combinedWorkspaces = false;
  let next = 0;
  let failure: { index: number; error: unknown } | undefined;

  const read = async (sourcePath: string): Promise<DiscoveredInstalledExtension | undefined> => {
    const installName = basename(sourcePath);
    let loaded: Awaited<ReturnType<typeof loadExtensionSource>>;
    try {
      loaded = await load(sourcePath, { accepted: true, extensionApiMode });
    } catch (error) {
      // Shutdown and worker saturation invalidate the whole snapshot. Treating
      // either as a broken package would delete installed choices during pruning.
      if (error instanceof PreparationUnavailableError) throw error;
      try {
        const metadataOnly = readExtensionSourceMetadata(sourcePath);
        if (
          !getExtensionApiVersionError(metadataOnly.metadata.name, metadataOnly.metadata.enginesPstdio, {
            extensionApiMode,
          })
        )
          throw error;
        loaded = metadataOnly;
      } catch {
        if (await isFolderDenied(sourcePath, error)) denied.add(sourcePath);
        deps.onLoadFailure?.({ error, installName, sourcePath });
        // User-edited installed sources can become invalid; project creation should still sync healthy extensions.
        return;
      }
    }
    const sourceHash = await hash(sourcePath);
    if (
      loaded.metadata.id === "pstdio.workspaces" &&
      "definition" in loaded &&
      Array.isArray(loaded.definition.workspaceTypes) &&
      loaded.definition.workspaceTypes.some(
        (provider) => typeof provider === "object" && provider !== null && "id" in provider && provider.id === "git",
      )
    )
      combinedWorkspaces = true;
    return {
      installName,
      displayName: loaded.metadata.displayName,
      extensionId: loaded.metadata.id,
      manifest: loaded.manifest,
      name: loaded.metadata.name,
      sourceHash,
      sourcePath,
      version: loaded.metadata.version,
    };
  };
  const fail = (index: number, error: unknown) => {
    if (!failure || index < failure.index) failure = { index, error };
  };
  const inspect = async () => {
    while (!failure && next < listing.paths.length) {
      const index = next++;
      const sourcePath = listing.paths[index]!;
      try {
        discovered[index] = await read(sourcePath);
      } catch (error) {
        // The folder still exists, so projects keep the extension while the others sync.
        if (isAccessDenied(error)) {
          denied.add(sourcePath);
          deps.onLoadFailure?.({ error, installName: basename(sourcePath), sourcePath });
        } else fail(index, error);
      }
    }
  };
  // Independent fresh reads may overlap, while registration retains disk order.
  // Drain admitted reads on failure before callers can tear down their source folders.
  await Promise.all(Array.from({ length: Math.min(2, listing.paths.length) }, inspect));
  if (failure) throw failure.error;
  const healthy = discovered.filter((extension): extension is DiscoveredInstalledExtension => extension !== undefined);

  return {
    discovered: combinedWorkspaces
      ? healthy.filter(({ extensionId }) => extensionId !== "pstdio.git-workspaces")
      : healthy,
    presentSourcePaths: [...healthy.map((extension) => extension.sourcePath), ...denied],
    root,
    rootExists: true,
  };
};

type InstalledExtensionSnapshot = Awaited<ReturnType<typeof discoverInstalledExtensions>>;

const syncSnapshotForProject = async (
  deps: Pick<SyncInstalledExtensionsDeps, "extensionService" | "onProjectExtensionInstancesPruned" | "projectId"> & {
    snapshot: InstalledExtensionSnapshot;
    snapshotStartedAt: string;
  },
) => {
  const { discovered, presentSourcePaths, root, rootExists } = deps.snapshot;
  const synced: SyncedInstalledExtension[] = [];

  for (const extension of discovered) {
    const result = await deps.extensionService.syncInstalledSourceForProject({
      ...extension,
      projectId: deps.projectId,
    });
    if (result === null) continue;
    // The hash of the folder as it is on disk, which the caller compares against the adopted hash.
    synced.push({ installName: extension.installName, sourceHash: extension.sourceHash ?? null });
  }

  if (rootExists) {
    const pruned = await deps.extensionService.pruneProjectExtensionInstances?.({
      activeSourcePaths: presentSourcePaths,
      projectId: deps.projectId,
      snapshotStartedAt: deps.snapshotStartedAt,
      sourcePathPrefix: root,
    });
    if (pruned && pruned.length > 0) {
      await deps.onProjectExtensionInstancesPruned?.({ projectId: deps.projectId, pruned });
    }
  }

  return synced;
};

export const syncInstalledExtensionsForProject = async (deps: SyncInstalledExtensionsDeps) => {
  const snapshotStartedAt = new Date().toISOString();
  const snapshot = await discoverInstalledExtensions(deps);

  return syncSnapshotForProject({ ...deps, snapshot, snapshotStartedAt });
};

export const syncInstalledExtensionsForProjects = async (deps: SyncInstalledExtensionsForProjectsDeps) => {
  const snapshotStartedAt = new Date().toISOString();
  const projects = await deps.projectService.list();
  if (!projects.length) return [];
  const snapshot = await discoverInstalledExtensions(deps);
  const synced: Array<Array<SyncedInstalledExtension & { projectId: string }>> = [];
  let next = 0;
  const sync = async () => {
    while (next < projects.length) {
      const index = next++;
      const projectId = projects[index]!.id;
      try {
        const projectSynced = await syncSnapshotForProject({ ...deps, projectId, snapshot, snapshotStartedAt });
        synced[index] = projectSynced.map((entry) => ({ ...entry, projectId }));
      } catch (error) {
        if (!(error instanceof ProjectNotFoundError) || error.projectId !== projectId) throw error;
      }
    }
  };
  // A project's frontend refresh must not hold every other project's disabled
  // registration behind it. Bound admission and drain work before returning.
  const results = await Promise.allSettled(Array.from({ length: Math.min(2, projects.length) }, sync));
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (failures.length) throw new AggregateError(failures, "Installed extension discovery failed");
  return synced.flat();
};
