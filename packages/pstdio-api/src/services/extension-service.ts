import {
  attachUnlessRemoved,
  createExtensionSourceReaders,
  type EnableInstalledSourceInput,
  type ExtensionServiceDeps,
  ProjectNotFoundError,
  projectOfInstance,
  type RegisterInstalledSourceInput,
  type SyncInstalledSourceInput,
} from "./extension-service-support";

export type {
  EnableInstalledSourceInput,
  RegisterInstalledSourceInput,
  SourceKind,
  SyncInstalledSourceInput,
} from "./extension-service-support";
export { ExtensionNameConflictError, ProjectNotFoundError } from "./extension-service-support";

import { existsSync } from "node:fs";
import { dirname, relative } from "node:path";
import { pstdioExtensionsRoot, withRequestedPreparation } from "pstdio-extensions";
import { settlePreparedInstall } from "../features/extensions/extension-install-transaction";
import { hashExtensionSourceAsync, type LoadedExtensionSnapshot } from "../features/extensions/extension-runtime";
import { activatePublishedExtensions } from "./activate-published-extension";
import { createExtensionChoicePolicy } from "./extension-choice-policy";
import { serializeExtensionChoices } from "./extension-choice-service";
import { assertExpectedExtensionProvider, createExtensionEnablement } from "./extension-enablement";
import {
  type PruneProjectExtensionInstancesInput,
  pruneProjectExtensionInstances as pruneProjectExtensionInstancesImpl,
  removeUnusedFolderSources,
} from "./extension-prune";
import {
  createWebviewBuildReports,
  reconcileRestoredSource,
  reloadInstalledSourceBySourcePath as reloadInstalledSourceBySourcePathImpl,
} from "./extension-reload";
import { createExtensionSourceMutations, createExtensionSourceRefresh } from "./extension-source-mutations";
import { createInstalledSourceRegistrar } from "./extension-source-registration";
import { uninstallProjectExtension as uninstallProjectExtensionImpl } from "./extension-uninstall";

export type { PruneProjectExtensionInstancesInput } from "./extension-prune";

export const createExtensionService = (deps: ExtensionServiceDeps) => {
  const { listEnabledSourcesForProject, hasEnabledProjectSource, listProjectInstances, getProjectExtensionInstance } =
    createExtensionSourceReaders(deps);
  const { assertProjectChoice, assertInstalledSourceChoice } = createExtensionChoicePolicy(deps);
  const mutateSource = createExtensionSourceMutations();
  const emitInstalledSource = (source: unknown) => {
    deps.eventBus?.emit("installed_extension_sources", "set", source);
  };

  const emitExtensionInstance = (instance: unknown) => {
    deps.eventBus?.emit("extension_instances", "set", instance);
  };

  const { adoptDefaultSourceForProject, claimExtensionId, setProjectExtensionEnabled } = createExtensionEnablement({
    ...deps,
    assertProjectChoice,
    emitExtensionInstance,
    onDefaultAdopted: (sourcePath) => withRequestedPreparation(() => notifyInstalledSourcesChanged(sourcePath)),
  });

  const notifyInstalledSourcesChanged = async (sourcePath?: string, validatedSource?: LoadedExtensionSnapshot) => {
    await deps.onInstalledSourcesChanged?.(sourcePath, validatedSource);
  };

  const reloadDeps = {
    mutateSource,
    authorizeChange: assertInstalledSourceChoice,
    installedExtensionSourcesService: deps.installedExtensionSourcesService,
    emitInstalledSource,
    notifyInstalledSourcesChanged,
    hashExtension: deps.hashExtension,
    checkExtension: deps.checkExtension,
  };

  const registerSource = createInstalledSourceRegistrar({
    sources: deps.installedExtensionSourcesService,
    emitInstalledSource,
    authorizeChange: assertInstalledSourceChoice,
  });
  // Publishing a prepared tool includes its live notification/imports. Keep that
  // adoption from inheriting startup priority and being repeatedly retired by readers.
  const registerInstalledSource = (input: RegisterInstalledSourceInput) =>
    withRequestedPreparation(async () => {
      // File promotion must be serialized with attachments. Metadata-only writers
      // retain their optimistic registration, including stale discovery reconciliation.
      const result =
        input.installation || input.verifyBeforeActivation
          ? await mutateSourceAndRefresh(input.sourcePath, (notify) => registerSource(input, notify))
          : await registerSource(input, notifyInstalledSourcesChanged);
      return result.installedSource;
    });

  const getInstalledSource = (installName: string) =>
    deps.installedExtensionSourcesService.getByInstallName(installName);

  const findProjectInstanceForSource = async (
    input: Pick<EnableInstalledSourceInput, "projectId">,
    installedSource: Awaited<ReturnType<typeof registerInstalledSource>>,
  ) => {
    return deps.extensionInstancesService.findByScopeInstalledSource("project", input.projectId, installedSource.id);
  };

  const assertProjectExists = async (projectId: string) => {
    if (!(await deps.projectService.get(projectId))) throw new ProjectNotFoundError(projectId);
  };

  const createProjectInstance = async (
    input: Pick<EnableInstalledSourceInput, "projectId">,
    installedSource: Awaited<ReturnType<typeof registerInstalledSource>>,
  ) => {
    try {
      return await deps.extensionInstancesService.create({
        installed_extension_id: installedSource.id,
        scope_id: input.projectId,
        scope_type: "project",
        enabled: false,
      });
    } catch (error) {
      const raced = await findProjectInstanceForSource(input, installedSource);
      if (!raced) throw error;
      return raced;
    }
  };

  const enableInstalledSourceForProject = async (
    input: EnableInstalledSourceInput,
    options: { expectedProvider?: string } = {},
  ) => {
    // Prefix ownership is checked before the source and instance rows exist, so a
    // rejected enable leaves nothing behind to clean up.
    try {
      await assertProjectChoice(input.projectId, input.extensionId);
      await assertExpectedExtensionProvider(getProjectExtensionInstance, input, options.expectedProvider);
      await deps.validateResourcePrefixes?.(input.projectId, {
        extension_id: input.extensionId,
        source_kind: input.sourceKind ?? "local_path",
        source_path: input.sourcePath,
        preparedRevision: input.preparedRevision,
      });
      await assertProjectExists(input.projectId);
      const installedSource = await registerInstalledSource(input);
      const existing = await findProjectInstanceForSource(input, installedSource);
      const candidate =
        existing ?? (await mutateSource(input.sourcePath, () => createProjectInstance(input, installedSource)));
      const instance = await claimExtensionId(candidate, installedSource, options.expectedProvider);
      if (!instance) throw new Error(`Failed to enable extension: ${input.name}`);
      // Registration precedes the first enabled owner, so its execution-gated
      // notification cannot finish this source's frontend until the claim exists.
      if (!existing?.enabled)
        await withRequestedPreparation(() => notifyInstalledSourcesChanged(installedSource.source_path));

      return { installedSource, instance };
    } catch (error) {
      if (input.installation) await settlePreparedInstall(input.installation, false);
      throw error;
    }
  };

  const mutateSourceAndRefresh = createExtensionSourceRefresh(mutateSource, notifyInstalledSourcesChanged);

  const attachProjectInstance = async (
    projectId: string,
    installedSource: Awaited<ReturnType<typeof registerInstalledSource>>,
  ) => {
    const existing = await findProjectInstanceForSource({ projectId }, installedSource);
    const candidate = existing ?? (await createProjectInstance({ projectId }, installedSource));
    if (!existing) emitExtensionInstance(candidate);
    return { installedSource, instance: candidate };
  };

  const syncInstalledSourceForProject = (input: SyncInstalledSourceInput) =>
    mutateSourceAndRefresh(input.sourcePath, async (notify) => {
      if (!(deps.sourceExists ?? existsSync)(input.sourcePath)) return null;
      await assertProjectExists(input.projectId);
      const { installedSource, created } = await registerSource(input, notify, "discovery");
      // The user's existing installation outlives the last project that used it.
      const preserveSource = !created && relative(pstdioExtensionsRoot(), dirname(installedSource.source_path)) === "";
      return attachUnlessRemoved(deps, input.projectId, installedSource, attachProjectInstance, preserveSource);
    });

  const attachRegisteredSourceForProject = async (input: { projectId: string; installedSourceId: string }) => {
    const source = await deps.installedExtensionSourcesService.get(input.installedSourceId);
    if (!source) return null;
    return mutateSource(source.source_path, async () => {
      const current = await deps.installedExtensionSourcesService.get(source.id);
      if (!current || !(deps.sourceExists ?? existsSync)(current.source_path)) return null;
      await assertProjectExists(input.projectId);
      return attachProjectInstance(input.projectId, current);
    });
  };

  const removeProjectExtensionInstance = async (instanceId: string) => {
    const instance = await deps.extensionInstancesService.get(instanceId);
    if (instance?.scope_type === "project") {
      const source = await deps.installedExtensionSourcesService.get(instance.installed_extension_id);
      if (source) await assertProjectChoice(instance.scope_id, source.extension_id);
    }
    const removed = await deps.extensionInstancesService.remove(instanceId);
    if (removed) deps.eventBus?.emit("extension_instances", "delete", removed);
    return removed;
  };

  const pruneProjectExtensionInstances = async (input: PruneProjectExtensionInstancesInput) => {
    const project = await deps.projectService.get(input.projectId);
    if (!project) throw new ProjectNotFoundError(input.projectId);

    return pruneProjectExtensionInstancesImpl({ ...deps, notifyInstalledSourcesChanged }, input);
  };

  return serializeExtensionChoices(
    {
      assertProjectChoice,
      assertInstalledSourceChoice,
      adoptDefaultSourceForProject,
      hasDefaultSourceChoice: deps.extensionInstancesService.hasProjectDefaultChoice,
      recordDefaultSourceChoice: deps.extensionInstancesService.recordProjectDefaultChoice,
      activatePublishedExtensions: (inputs: Parameters<typeof activatePublishedExtensions>[1]) =>
        activatePublishedExtensions(
          {
            sources: deps.installedExtensionSourcesService,
            instances: deps.extensionInstancesService,
            emitRemoved: (row) => deps.eventBus?.emit("installed_extension_sources", "delete", row),
            emitInstance: emitExtensionInstance,
            emitInstanceRemoved: (row) => deps.eventBus?.emit("extension_instances", "delete", row),
            refresh: notifyInstalledSourcesChanged,
            emit: emitInstalledSource,
          },
          inputs,
        ),
      enableInstalledSourceForProject,
      attachRegisteredSourceForProject,
      getInstalledSource,
      getInstalledSourceById: deps.installedExtensionSourcesService.get,
      getProjectExtensionInstance,
      hasEnabledProjectSource,
      listEnabledSourcesForProject,
      listProjectExtensionInstances: listProjectInstances,
      installedSourceProjectIds: async (sourceId: string) =>
        (await deps.extensionInstancesService.list({ installed_extension_id: sourceId, scope_type: "project" })).map(
          ({ scope_id }) => scope_id,
        ),
      reconcileRestoredSource: async (sourcePath: string) => {
        // Preparation can wait for an enable operation that needs source ownership.
        // Never hold that ownership while sampling the watcher's background hash.
        const sourceHash = await hashExtensionSourceAsync(sourcePath);
        const restored = await mutateSource(sourcePath, async () => {
          const sources = deps.installedExtensionSourcesService;
          const observed = await sources.getBySourcePath(sourcePath);
          return observed && reconcileRestoredSource(sources, observed, sourceHash);
        });
        return { sourceHash, restored };
      },
      reloadInstalledSourceBySourcePath: (sourcePath: string) =>
        reloadInstalledSourceBySourcePathImpl(reloadDeps, sourcePath),
      removeProjectExtensionInstance,
      pruneProjectExtensionInstances,
      removeUnusedFolderSources: (folder: string) =>
        removeUnusedFolderSources({ ...deps, notifyInstalledSourcesChanged }, folder),
      ...createWebviewBuildReports(reloadDeps, mutateSource),
      registerInstalledSource,
      setProjectExtensionEnabled,
      syncInstalledSourceForProject,
      uninstallProjectExtension: async (input: { instanceId: string; projectId: string; deleteUserData?: boolean }) => {
        const record = await getProjectExtensionInstance(input.projectId, input.instanceId);
        if (!record) return null;
        await assertProjectChoice(input.projectId, record.installedSource.extension_id);
        return mutateSourceAndRefresh(record.installedSource.source_path, async (notify) => {
          await assertInstalledSourceChoice(record.installedSource.id);
          return uninstallProjectExtensionImpl({ ...deps, notifyInstalledSourcesChanged: notify }, input);
        });
      },
    },
    (instanceId) => projectOfInstance(deps.extensionInstancesService, instanceId),
  );
};
