import type {
  InstallExtensionRequest,
  ProjectExtensionInstance,
  UploadExtensionRequest,
  WorkbenchExtensionAutomationRecord,
} from "pst-api-contracts";
import { canonicalRuntimeId } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import { ExtensionUpgradeUnavailableError } from "../../services/extension-upgrade-unavailable-error";
import type { RouteDeps } from "../deps";
import { provisionProjectWorkspaces } from "../workspaces/provision-coordinator";
import { legacyGitProviderId, runtimeProviderId, worktreeProviderId } from "../workspaces/workspace-provider-identity";
import { reconcileProviderWorkspaces } from "../workspaces/workspace-provider-reconciliation";
import { findWorkspaceProviderRecord } from "../workspaces/workspace-provider-runtime";
import { adoptWorkspacesTool } from "./adopt-workspaces-tool";
import { createSingleCatalogInstaller } from "./catalog-installation";
import type { ExtensionsRouteDeps } from "./deps";
import { setDeviceAutomationEnabled } from "./device-automations";
import { inspectInstallTarget, prepareReviewedInstall } from "./extension-install-target";
import { settlePreparedInstall } from "./extension-install-transaction";
import { extensionChangesWorkspaceProvisioning } from "./extension-skill-cleanup";
import { SourceError } from "./github-git";
import { installExtensionPack } from "./install-extension-pack";
import { toExtensionEnableInput } from "./install-extension-source";
import { withProjectExtensionChoices } from "./project-extension-choices";
import { toProjectExtensionInstance } from "./project-extension-instance";
import { openPublishedCatalog } from "./publication/catalog";
import { hasPublishedChoice, readPublishedChoice } from "./publication/catalog-access";
import { removeSharedSelection, shareEnabledChoice } from "./publication/change-catalog";
import { selectPublicationSource } from "./publication/prepare-activation";
import { publishedRevisionOf } from "./publication/source";
import { PublicationAccessDenied } from "./publication/types";
import { enabledPackProjectIds } from "./upgrade-extension-pack";

export type LifecycleDeps = ExtensionsRouteDeps & {
  installedExtensionSourcesService: RouteDeps["installedExtensionSourcesService"];
  provisionProjectWorkspaces?: typeof provisionProjectWorkspaces;
};

export type ProjectExtensionLifecycle = ReturnType<typeof createProjectExtensionLifecycle>;

export type ProjectExtensionLifecycleRouteDeps = ExtensionsRouteDeps & {
  projectExtensionLifecycle: ProjectExtensionLifecycle;
};

export class ExtensionProviderInUseError extends Error {}

const extensionProviderWorkspaces = async (deps: LifecycleDeps, projectId: string, extensionId: string) => {
  const prefix = `${extensionId}.workspace-type.`;
  const workspaces = await deps.workspaceService.listForProviderReconciliation(projectId);
  const legacyProvider =
    ["pstdio.git-workspaces", "pstdio.workspaces"].includes(extensionId) &&
    workspaces.some((workspace) => [worktreeProviderId, legacyGitProviderId].includes(workspace.provider_id));
  // The legacy provider and its successor share public IDs. Resolve that handoff
  // only when those workspaces exist; ordinary removal needs no project runtime.
  const runtime = legacyProvider ? (await deps.extensionRuntimeCatalog.get(projectId)).runtime : undefined;
  return workspaces.filter((workspace) => {
    const provider = runtime && findWorkspaceProviderRecord(runtime, workspace.provider_id);
    if (provider) return provider.extensionId === extensionId;
    // Provider IDs identify their owner without loading every tool in the project.
    // A suspended runtime read must not prevent removing an unrelated tool.
    // A disabled predecessor still owns its checkouts until an active successor takes over.
    if (
      extensionId === "pstdio.git-workspaces" &&
      [worktreeProviderId, legacyGitProviderId].includes(workspace.provider_id)
    )
      return true;
    return runtimeProviderId(workspace.provider_id).startsWith(prefix);
  });
};

const refreshProviderWorkspaces = async (deps: LifecycleDeps, projectId: string, extensionId: string) => {
  if ((await extensionProviderWorkspaces(deps, projectId, extensionId)).length)
    await reconcileProviderWorkspaces(deps, projectId);
};

export const completeProjectExtensionInstallation = async (
  deps: LifecycleDeps,
  projectId: string,
  extensionId: string,
) => {
  const enabled = (await deps.extensionService.listProjectExtensionInstances(projectId)).filter(
    (record) => record.instance.enabled,
  );
  const selected = enabled.find((record) => record.installedSource.extension_id === extensionId);
  if (selected && (await extensionChangesWorkspaceProvisioning(deps, selected.installedSource)))
    await (deps.provisionProjectWorkspaces ?? provisionProjectWorkspaces)(deps, projectId);
  if (selected) await refreshProviderWorkspaces(deps, projectId, selected.installedSource.extension_id);
  if (selected?.installedSource.extension_id === "pstdio.workspaces") await adoptWorkspacesTool(deps, projectId);
};

export const installProjectExtensionPack = async (
  deps: LifecycleDeps,
  projectId: string,
  pack: { id: string; extensionPack?: readonly string[] },
  defaultSelection = false,
  completed?: Set<string>,
) => {
  if (!pack.extensionPack) return;
  if (!deps.extensionUpgradeService) throw new ExtensionUpgradeUnavailableError("Pack installation is unavailable.");
  const installMember = createSingleCatalogInstaller({
    ...deps,
    extensionUpgradeService: deps.extensionUpgradeService,
  });
  const choices = defaultSelection ? await openPublishedCatalog(deps, projectId) : undefined;
  await installExtensionPack(pack.id, async (member) => {
    if (member === pack.id) return pack;
    // A default pack cannot override the shared choice of a member, including a tombstone.
    if (choices && (await hasPublishedChoice(choices, member))) return { id: member };
    const installed = await installMember(member, new AbortController().signal, projectId);
    completed?.add(installed.id);
    await completeProjectExtensionInstallation(deps, projectId, installed.id);
    return installed;
  });
};

const installFailure = (error: unknown, id: string, completed: Set<string>) => {
  if (!completed.size) return error;
  const step = completed.has(id) ? "Workspace setup" : "Pack installation";
  const detail = error instanceof Error ? error.message : "Installation interrupted.";
  return new SourceError(
    `${step} failed. Enabled: ${[...completed].join(", ")}. ${detail} Retry to reuse enabled members.`,
    409,
    "extension_partially_installed",
  );
};
export const createProjectExtensionLifecycle = (deps: LifecycleDeps) => {
  const changesWorkspaceProvisioning = (
    installedSource: Awaited<ReturnType<LifecycleDeps["extensionService"]["getInstalledSource"]>>,
  ) => {
    if (!installedSource) return Promise.resolve(false);
    return extensionChangesWorkspaceProvisioning(deps, installedSource);
  };

  const provisionWhenRequired = async (projectId: string, required: boolean) => {
    if (!required) return;
    await (deps.provisionProjectWorkspaces ?? provisionProjectWorkspaces)(deps, projectId);
  };

  const projectExtension = async (
    instance: NonNullable<Awaited<ReturnType<LifecycleDeps["extensionService"]["setProjectExtensionEnabled"]>>>,
    installedSource: NonNullable<Awaited<ReturnType<LifecycleDeps["extensionService"]["getInstalledSource"]>>>,
  ): Promise<ProjectExtensionInstance> =>
    toProjectExtensionInstance(instance, installedSource, installedSource.source_hash, {
      extensionApiMode: deps.extensionApiMode,
      canUpgrade: await deps.extensionUpgradeService?.canUpgrade(installedSource),
    });

  const copiesOf = async (projectId: string, extensionId: string) =>
    (await deps.extensionService.listProjectExtensionInstances(projectId)).filter(
      ({ installedSource }) => installedSource.extension_id === extensionId,
    );

  const sharedCatalogFor = async (
    projectId: string,
    source: { extension_id: string; source_ref: string | null },
    removing = false,
  ) => {
    const catalog = await openPublishedCatalog(deps, projectId);
    const record = await readPublishedChoice(catalog, source.extension_id);
    if (!record.exists) return;
    if (record.removed) {
      // An old removal cannot disable a tool kept after a team requirement.
      // Only a new uninstall of the published copy may replace that decision.
      if (!removing || catalog.storage !== "records" || !publishedRevisionOf(source.source_ref)) return;
      const decision = (await catalog.readPolicy()).find((row) => row.extensionId === source.extension_id);
      if (!decision || decision.selectionId === record.teamPolicyRevision) return;
    }
    if (await deps.accountService.canPublishProjectExtensions(projectId)) return catalog;
    // A private override can still be changed or removed on this device.
    if (publishedRevisionOf(source.source_ref)) throw new PublicationAccessDenied();
  };

  const install = async (
    projectId: string,
    input: InstallExtensionRequest | UploadExtensionRequest,
    signal?: AbortSignal,
  ) => {
    const { source, verify } = await prepareReviewedInstall(deps, projectId, input, signal);
    const completed = new Set<string>();
    try {
      await verify?.();
      if (source.metadata.extensionPack) {
        const previous = await deps.installedExtensionSourcesService.getBySourcePath(source.targetPath);
        const projects =
          previous?.extension_id === source.metadata.id && previous.source_hash !== source.sourceHash
            ? await enabledPackProjectIds(deps.extensionService, previous.id)
            : [];
        for (const target of new Set([projectId, ...projects]))
          await installProjectExtensionPack(deps, target, source.metadata, false, completed);
      }
      const result = await deps.extensionService.enableInstalledSourceForProject({
        projectId,
        installName: source.installName,
        ...toExtensionEnableInput(source),
        verifyBeforeActivation: verify,
      });
      completed.add(source.metadata.id);
      await provisionWhenRequired(projectId, await changesWorkspaceProvisioning(result.installedSource));
      return { source, extension: await projectExtension(result.instance, result.installedSource) };
    } catch (error) {
      if (source.installation)
        await settlePreparedInstall(source.installation, false).catch((err) =>
          apiLogger.error(
            { err, event: "extension.pack.cleanup_failed", extensionId: source.metadata.id },
            "Pack installation cleanup failed",
          ),
        );
      throw installFailure(error, source.metadata.id, completed);
    }
  };

  const setEnabled = async (
    projectId: string,
    instanceId: string,
    enabled: boolean,
    options?: { defaultSelection?: boolean },
  ) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;
    const requiresProvisioning = await changesWorkspaceProvisioning(existing.installedSource);

    const extensionId = existing.installedSource.extension_id;
    const catalog = await sharedCatalogFor(projectId, existing.installedSource);
    if (enabled)
      await installProjectExtensionPack(
        deps,
        projectId,
        {
          id: extensionId,
          extensionPack: (existing.installedSource.manifest_json as { extensionPack?: string[] }).extensionPack,
        },
        options?.defaultSelection,
      );
    const updated = options?.defaultSelection
      ? await deps.extensionService.setProjectExtensionEnabled(instanceId, enabled, options)
      : await deps.extensionService.setProjectExtensionEnabled(instanceId, enabled);
    if (!updated) return null;
    await refreshProviderWorkspaces(deps, projectId, extensionId);
    // Shared only after this device accepted the change, so other devices never get a state it refused.
    // A leftover copy that this device does not run leaves the shared choice alone.
    if (catalog && selectPublicationSource(await copiesOf(projectId, extensionId))?.instance.id === instanceId)
      await shareEnabledChoice(deps, projectId, extensionId, enabled);

    await provisionWhenRequired(projectId, requiresProvisioning);
    return projectExtension(updated, existing.installedSource);
  };

  const setAutomationEnabled = async (
    projectId: string,
    instanceId: string,
    automationId: string,
    enabled: boolean,
  ): Promise<WorkbenchExtensionAutomationRecord | null> => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;

    const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
    const schedule = snapshot.runtime.schedules.find(
      (candidate) =>
        candidate.id === canonicalRuntimeId(snapshot.runtime, automationId) &&
        candidate.extensionId === existing.installedSource.extension_id,
    );
    if (!schedule) return null;

    await setDeviceAutomationEnabled(deps, projectId, { scheduleId: schedule.id, instanceId, enabled });

    return {
      id: schedule.id,
      localId: schedule.localId,
      extensionId: schedule.extensionId,
      extensionInstanceId: instanceId,
      title: schedule.title,
      cron: schedule.cron,
      commandId: schedule.commandId,
      enabled,
    };
  };

  // Uninstall removes this installation from every project that uses the same folder.
  // Purging the last provider would discard unsent saves, then download the relay copy again.
  const checkDataRemoval = async (sourceId: string, extensionId: string) => {
    for (const projectId of await deps.extensionService.installedSourceProjectIds(sourceId)) {
      if ((await deps.accountService.projectSyncStatus(projectId)).state === "local") continue;
      const copies = await copiesOf(projectId, extensionId);
      if (copies.some(({ installedSource }) => installedSource.id !== sourceId)) continue;
      throw new ExtensionProviderInUseError(
        "Cloud sync keeps this extension’s data on this device. Uninstall without deleting data, or make the synced project local first.",
      );
    }
  };

  const uninstall = async (input: { projectId: string; instanceId: string; deleteUserData: boolean }) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(input.projectId, input.instanceId);
    if (!existing) return null;
    const requiresProvisioning = await changesWorkspaceProvisioning(existing.installedSource);
    const providerWorkspaces = await extensionProviderWorkspaces(
      deps,
      input.projectId,
      existing.installedSource.extension_id,
    );
    if (providerWorkspaces.length > 0) {
      throw new ExtensionProviderInUseError(
        `Extension still owns ${providerWorkspaces.length} provider-backed workspace(s). Delete them before uninstalling.`,
      );
    }
    const extensionId = existing.installedSource.extension_id;
    if (input.deleteUserData) await checkDataRemoval(existing.installedSource.id, extensionId);
    // Removing a leftover copy that this device does not run keeps the extension on every device.
    const runsSelectedCopy =
      selectPublicationSource(await copiesOf(input.projectId, extensionId))?.instance.id === input.instanceId;
    // The shared removal comes first, so a sync cannot reinstall the extension in between.
    const catalog = runsSelectedCopy && (await sharedCatalogFor(input.projectId, existing.installedSource, true));
    const restoreSharedSelection = catalog ? await removeSharedSelection(catalog, extensionId) : undefined;
    let result: Awaited<ReturnType<LifecycleDeps["extensionService"]["uninstallProjectExtension"]>>;
    try {
      result = await deps.extensionService.uninstallProjectExtension(input);
    } catch (error) {
      // This device still runs the extension, so other devices keep it too.
      // The caller needs the uninstall's own error, even when restoring the shared selection fails.
      await restoreSharedSelection?.().catch((restore) =>
        apiLogger.error(
          { event: "extension.publication.restore_failed", projectId: input.projectId, extensionId, err: restore },
          "The shared extension selection could not be restored after a failed uninstall",
        ),
      );
      throw error;
    }
    if (!result) return null;
    if (input.deleteUserData) {
      try {
        await deps.extensionConnectionService.removeExtension(input.projectId, extensionId);
      } catch (error) {
        apiLogger.error(
          { err: error, event: "extension.connection_cleanup.deferred", projectId: input.projectId },
          "Extension connection cleanup will retry at startup",
        );
      }
    }

    await provisionWhenRequired(input.projectId, requiresProvisioning);
    return result.retainedData ? ("retained-disabled" as const) : ("removed" as const);
  };

  return {
    install,
    inspectInstallTarget: (projectId: string, input: Parameters<typeof inspectInstallTarget>[2]) =>
      inspectInstallTarget(deps, projectId, input),
    setAutomationEnabled,
    setEnabled: (projectId: string, instanceId: string, enabled: boolean, options?: { defaultSelection?: boolean }) =>
      withProjectExtensionChoices(deps.extensionService, projectId, () =>
        setEnabled(projectId, instanceId, enabled, options),
      ),
    uninstall: (input: Parameters<typeof uninstall>[0]) =>
      withProjectExtensionChoices(deps.extensionService, input.projectId, () => uninstall(input)),
  };
};
