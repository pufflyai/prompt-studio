import { resolve } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";

import type { ExtensionRelease } from "../app-config";
import { requireExtensionRegistry } from "../features/extensions/extension-catalog";
import { ExtensionUpgradeNeedsReviewError, mergedReleaseBase } from "../features/extensions/extension-upgrade-baseline";
import {
  type InstallExtensionSourceInput,
  installExtensionSource as installExtensionSourceDefault,
  toExtensionEnableInput,
} from "../features/extensions/install-extension-source";
import { linkedFolderChanged, parseLinkedFolderRef } from "../features/extensions/linked-folder-source";
import { loadRegistryCatalog } from "../features/extensions/registry-catalog";
import {
  enabledPackProjectIds,
  installUpgradedPackMembers,
  type PackMemberInstaller,
} from "../features/extensions/upgrade-extension-pack";
import type { RegistryReleaseTarget } from "../features/extensions/warm-extension-release";
import type { createExtensionService } from "./extension-service";
import { createExtensionSourceInstaller } from "./extension-source-installer";
import type { UpgradeDestination } from "./extension-upgrade-input";
import { linkedFolderUpgradeInput } from "./extension-upgrade-linked-folder";
import { findLocalProvider, type UpgradeInstance } from "./extension-upgrade-local-provider";
import { createExtensionUpgradeReviewService } from "./extension-upgrade-review-service";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";
import { createPublishedExtensionAlternative } from "./published-extension-alternative";
import { createRegistryExtensionSource } from "./registry-extension-source";

export type ExtensionService = Pick<
  ReturnType<typeof createExtensionService>,
  | "enableInstalledSourceForProject"
  | "getInstalledSource"
  | "getProjectExtensionInstance"
  | "listProjectExtensionInstances"
  | "installedSourceProjectIds"
  | "registerInstalledSource"
  | "assertInstalledSourceChoice"
>;

type WorkspaceService = {
  getDefault(projectId: string): Promise<{ root_path: string | null; execution_kind?: string } | null>;
};

export type ExtensionUpgradeServiceDeps = {
  extensionApiMode?: ExtensionApiMode;
  extensionService: ExtensionService;
  home?: string;
  installPackMembers?: PackMemberInstaller;
  prefetchRegistryRelease?: (target: RegistryReleaseTarget) => void;
  installExtensionSource?: (input: InstallExtensionSourceInput) => ReturnType<typeof installExtensionSourceDefault>;
  release: ExtensionRelease | null;
  workspaceService: WorkspaceService;
};

type UpgradeSource = {
  install_name: string;
  extension_id?: string;
  manifest_json?: unknown;
  source_ref: string | null;
  source_kind?: string;
  version?: string | null;
};

const extensionUpgradeDestination = async (
  deps: ExtensionUpgradeServiceDeps,
  projectId: string | undefined,
  source: { source_path: string; source_ref: string | null; version?: string | null },
  sourceRepoPath?: string,
): Promise<UpgradeDestination> => {
  const root = projectId ? (await deps.workspaceService.getDefault(projectId))?.root_path : sourceRepoPath;
  const { source_path: path, source_ref: ref, version } = source;
  const repoPath = root && resolve(root, ".pstdio/extensions") === resolve(path, "..") ? root : undefined;
  return {
    installedSourcePath: path,
    upgradeFromVersion: version ?? null,
    upgradeBase: { path, ref },
    ...(repoPath ? { repoPath } : {}),
  };
};

export const createExtensionUpgradeService = (deps: ExtensionUpgradeServiceDeps) => {
  const extensionApiMode = deps.extensionApiMode ?? legacyExtensionApi;
  const selectedInstall = deps.installExtensionSource ?? installExtensionSourceDefault;
  const install = (input: InstallExtensionSourceInput) => selectedInstall({ ...input, extensionApiMode });
  const registry = createRegistryExtensionSource(deps);
  const catalog = async () => loadRegistryCatalog(requireExtensionRegistry(deps.release), extensionApiMode);
  const separateLocalProvider = (projectId: string, current: UpgradeInstance) =>
    findLocalProvider(deps.extensionService, projectId, current);
  const publishedAlternative = createPublishedExtensionAlternative(catalog);
  const canUpgrade = async (source: UpgradeSource) => {
    const linked = parseLinkedFolderRef(source.source_ref);
    if (linked) return linkedFolderChanged(linked);
    return registry.canUpgrade(source);
  };
  const installSource = createExtensionSourceInstaller({ deps, install });

  type InstalledSource = NonNullable<Awaited<ReturnType<ExtensionService["getInstalledSource"]>>>;
  type ExistingInstance = NonNullable<Awaited<ReturnType<ExtensionService["getProjectExtensionInstance"]>>>;
  const resolveRecordedUpgradeInput = async (
    projectId: string | undefined,
    existing: Pick<ExistingInstance, "installedSource">,
    repoPath?: string,
  ): Promise<InstallExtensionSourceInput> => {
    const { installedSource } = existing;
    await deps.extensionService.assertInstalledSourceChoice(installedSource.id);
    const registrySource = await registry.upgradeTarget(installedSource);
    if (!registrySource)
      throw new ExtensionUpgradeUnavailableError(
        "Only PSX releases can be updated. To change a pinned source, install it again.",
      );
    return {
      source: registrySource.id,
      registrySource,
      ...(await extensionUpgradeDestination(deps, projectId, installedSource, repoPath)),
      installName: installedSource.install_name,
      force: true,
      retainBackup: true,
    };
  };

  const resolveUpgradeInput: typeof resolveRecordedUpgradeInput = async (projectId, existing, repoPath) =>
    (await linkedFolderUpgradeInput(existing.installedSource, deps.extensionService, () =>
      extensionUpgradeDestination(deps, projectId, existing.installedSource, repoPath),
    )) ?? resolveRecordedUpgradeInput(projectId, existing, repoPath);

  const registerInstalledUpgrade = async (source: InstalledSource, installed: Awaited<ReturnType<typeof install>>) => {
    await installUpgradedPackMembers(
      installed.metadata.extensionPack ? await enabledPackProjectIds(deps.extensionService, source.id) : [],
      installed,
      deps.installPackMembers,
    );
    const installedSource = await deps.extensionService.registerInstalledSource({
      installName: installed.installName,
      ...toExtensionEnableInput(installed),
    });

    return {
      changed: source.source_hash !== installed.sourceHash,
      installedSource,
    };
  };

  const registerUpgrade = async (existing: ExistingInstance, installed: Awaited<ReturnType<typeof install>>) => {
    return { ...(await registerInstalledUpgrade(existing.installedSource, installed)), instance: existing.instance };
  };
  const upgradeInstalled = async (source: InstalledSource, repoPath?: string) => {
    const input = await resolveUpgradeInput(undefined, { installedSource: source }, repoPath);
    // Startup already admits unchanged sources by their stored hash, without needing the old release.
    delete input.upgradeBase;
    return registerInstalledUpgrade(source, await install(input));
  };

  const upgrade = async (projectId: string, instanceId: string) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;
    await deps.extensionService.assertInstalledSourceChoice(existing.installedSource.id);
    if (mergedReleaseBase(existing.installedSource.source_ref)) throw new ExtensionUpgradeNeedsReviewError();
    const local = await separateLocalProvider(projectId, existing);
    if (local)
      throw new ExtensionUpgradeNeedsReviewError(
        `Choose which version of ${local.installedSource.display_name} to use in this project.`,
      );
    const input = await resolveUpgradeInput(projectId, existing);
    return registerUpgrade(existing, await install(input));
  };

  return {
    extensionApiMode,
    canUpgrade,
    getCatalog: catalog,
    enabled: true,
    installSource,
    releaseRef: deps.release?.ref,
    get registry() {
      try {
        return requireExtensionRegistry(deps.release);
      } catch {
        return undefined;
      }
    },
    upgrade,
    upgradeInstalled,
    hasPublishedAlternative: publishedAlternative.available,
    reviews: createExtensionUpgradeReviewService({
      deps,
      install,
      resolveUpgradeInput,
      registerUpgrade,
      separateLocalProvider,
      resolvePublishedInput: publishedAlternative.input,
      extensionUpgradeDestination,
    }),
  };
};
