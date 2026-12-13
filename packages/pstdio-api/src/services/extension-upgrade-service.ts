import { resolve } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { GitUnavailableError, isGitAvailable } from "pstdio-wt";
import type { ExtensionRelease } from "../app-config";
import {
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  getExtensionCatalog,
  packagedExtensionCatalog,
  selectExtensionCatalogEntry,
} from "../features/extensions/extension-catalog";
import {
  type InstallExtensionSourceInput,
  installExtensionSource as installExtensionSourceDefault,
  toExtensionEnableInput,
} from "../features/extensions/install-extension-source";
import { compatibilityError } from "../features/extensions/project-extension-instance";
import { loadRegistryCatalog } from "../features/extensions/registry-catalog";
import { expectedSourceCommit } from "../features/extensions/release-source-commit";
import { isVerifiedSignedCatalog } from "../features/extensions/signed-catalog-cache";
import {
  enabledPackProjectIds,
  installUpgradedPackMembers,
  type PackMemberInstaller,
} from "../features/extensions/upgrade-extension-pack";
import type { RegistryReleaseTarget } from "../features/extensions/warm-extension-release";
import type { createExtensionService } from "./extension-service";
import { createExtensionSourceInstaller } from "./extension-source-installer";
import { parseExtensionSourceRef, resolveExtensionReleaseCommit } from "./extension-source-ref";
import {
  catalogUpgradeInput,
  installedCatalogEntry,
  recordedOriginInput,
  releaseRefFor,
  type UpgradeDestination,
  upgradeRef,
} from "./extension-upgrade-input";
import { findLocalProvider, localUpgradeFingerprint, type UpgradeInstance } from "./extension-upgrade-local-provider";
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
  catalog?: ExtensionCatalog | (() => Promise<ExtensionCatalog>);
  release: ExtensionRelease | null;
  resolveReleaseCommit?: (originUrl: string, releaseRef: string, sourcePath: string) => Promise<string>;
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

const matchesCatalogOrigin = (
  entry: ExtensionCatalogEntry | undefined,
  source: ReturnType<typeof parseExtensionSourceRef>,
) => !entry || !source || (entry.origin.url === source.url && entry.origin.path === source.path);

const recordedGitCatalogEntry = (
  entry: ExtensionCatalogEntry | undefined,
  parsed: ReturnType<typeof parseExtensionSourceRef>,
) => {
  const historical =
    entry?.origin.kind === "registry"
      ? packagedExtensionCatalog.extensions.find(
          (item) => item.extensionId === entry.extensionId && item.origin.kind === "git",
        )
      : entry;
  return parsed && matchesCatalogOrigin(historical, parsed) ? historical : undefined;
};

// A null successor marks a retired source whose projects do not migrate to a catalog entry.
const retiredHostFolders = new Map([
  ["extensions/git-workspaces", "pstdio.workspaces"],
  ["extensions/remote-workspaces", null],
  ["extensions/remote-testing", null],
]);
const repositoryKey = (url: string) =>
  url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .toLowerCase();

const isRetiredHostSource = (catalog: ExtensionCatalog, parsed: ReturnType<typeof parseExtensionSourceRef>) => {
  if (!parsed) return false;
  const successor = retiredHostFolders.get(parsed.path);
  if (successor === null) return repositoryKey(parsed.url) === "https://github.com/pufflyai/prompt-studio";
  const entry = successor && selectExtensionCatalogEntry(catalog, successor);
  return Boolean(entry && repositoryKey(entry.origin.url) === repositoryKey(parsed.url));
};

const upgradableOrigin = (
  catalog: ExtensionCatalog,
  entry: ExtensionCatalogEntry | undefined,
  parsed: ReturnType<typeof parseExtensionSourceRef>,
) => matchesCatalogOrigin(entry, parsed) && !isRetiredHostSource(catalog, parsed);

const releaseCommitKey = (origin: { url: string; path: string }, ref: string) =>
  `${origin.url}\0${origin.path}\0${ref}`;

const createReleaseCommitCache = (resolveCommit: typeof resolveExtensionReleaseCommit) => {
  const commits = new Map<string, Promise<string>>();
  const get = (origin: { url: string; path: string }, ref: string) => {
    const key = releaseCommitKey(origin, ref);
    let commit = commits.get(key);
    if (!commit) {
      commit = resolveCommit(origin.url, ref, origin.path).catch((error) => {
        if (commits.get(key) === commit) commits.delete(key);
        throw error;
      });
      commits.set(key, commit);
    }
    return commit;
  };
  return {
    get,
    invalidate(origin: { url: string; path: string }) {
      const prefix = releaseCommitKey(origin, "");
      for (const key of commits.keys()) if (key.startsWith(prefix)) commits.delete(key);
    },
  };
};

export const createExtensionUpgradeService = (deps: ExtensionUpgradeServiceDeps) => {
  const extensionApiMode = deps.extensionApiMode ?? legacyExtensionApi;
  const selectedInstall = deps.installExtensionSource ?? installExtensionSourceDefault;
  const install = (input: InstallExtensionSourceInput) => selectedInstall({ ...input, extensionApiMode });
  const registry = createRegistryExtensionSource(deps, install);
  const configuredCatalog = deps.catalog;
  const sourceCatalog =
    typeof configuredCatalog === "function"
      ? configuredCatalog
      : async () => configuredCatalog ?? (await getExtensionCatalog());
  const catalog = async () => {
    const recommendations = await sourceCatalog();
    if (
      configuredCatalog ||
      process.env.PSTDIO_EXTENSION_CATALOG ||
      process.env.PSTDIO_SIGNED_EXTENSION_CATALOG ||
      deps.release?.source !== "registry"
    )
      return recommendations;
    return loadRegistryCatalog(deps.release.ref.slice(4), recommendations, extensionApiMode);
  };
  const separateLocalProvider = (projectId: string, current: UpgradeInstance) =>
    findLocalProvider(catalog, deps.extensionService, projectId, current);
  const publishedAlternative = createPublishedExtensionAlternative(catalog, deps.release, extensionApiMode);
  const releaseCommits = createReleaseCommitCache(deps.resolveReleaseCommit ?? resolveExtensionReleaseCommit);
  const catalogEntry = async (installName: string) => selectExtensionCatalogEntry(await catalog(), installName);
  const catalogReleaseRef = (entry: ExtensionCatalogEntry) => releaseRefFor(entry, deps.release);
  // A Git install from the catalog's own repository and folder is host-managed, so it moves
  // to the registry. Any other Git or local source stays under its owner's control.
  const canMoveToRegistry = async (
    entry: ExtensionCatalogEntry | undefined,
    parsed: ReturnType<typeof parseExtensionSourceRef>,
    version: string | null | undefined,
  ) => {
    const recorded = recordedGitCatalogEntry(entry, parsed);
    if (!recorded || !version) return false;
    return registry.canUpgradeCatalog(recorded, version);
  };
  const canUpgradeGitSource = async (
    source: UpgradeSource,
    parsed: ReturnType<typeof parseExtensionSourceRef>,
    _origin: { url: string; path: string },
    releaseRef: string,
    expected?: string,
  ) => {
    if (parsed?.commit === (expected ?? releaseRef.toLowerCase())) return false;
    if (deps.release?.source !== "workspace" && !(await isGitAvailable())) return false;
    if (!parsed) return registry.matches(source) || compatibilityError(source, { extensionApiMode }) !== null;
    try {
      return parsed.commit !== (expected ?? (await releaseCommits.get(parsed, releaseRef)));
    } catch (error) {
      // Keep the recovery action available when the release ref cannot be checked yet.
      return !(error instanceof GitUnavailableError);
    }
  };
  const signedRegistryEntry = (source: UpgradeSource, selected?: ExtensionCatalog, entry?: ExtensionCatalogEntry) =>
    selected &&
    isVerifiedSignedCatalog(selected) &&
    entry?.extensionId === source.extension_id &&
    registry.fromHostRegistry(source)
      ? entry
      : undefined;
  const canUpgradeCatalogSource = async (
    source: UpgradeSource,
    selected: ExtensionCatalog,
    entry?: ExtensionCatalogEntry,
  ) => {
    const parsed = parseExtensionSourceRef(source.source_ref);
    const configuredRef = entry?.origin.ref ?? "{hostRelease}";
    if (deps.release?.source === "registry" && (configuredRef === "{hostRelease}" || entry?.origin.kind === "registry"))
      return canMoveToRegistry(entry, parsed, source.version);
    const origin = parsed ?? entry?.origin;
    const releaseRef = upgradeRef(entry, deps.release);
    if (!origin || !releaseRef || !upgradableOrigin(selected, entry, parsed)) return false;
    if (
      deps.release?.source === "workspace" &&
      entry?.origin.ref === "{hostRelease}" &&
      compatibilityError(source, { extensionApiMode })
    )
      return true;
    return canUpgradeGitSource(source, parsed, origin, releaseRef, entry && expectedSourceCommit(entry.origin));
  };
  const canUpgrade = async (source: UpgradeSource, snapshot?: ExtensionCatalog) => {
    if (registry.isCustom(source)) return registry.canUpgrade(source);
    const selected = snapshot ?? (await catalog());
    const entry = installedCatalogEntry(selected, source);
    if (entry === null) return false;
    const pinned = signedRegistryEntry(source, selected, entry);
    if (pinned) return canUpgradeGitSource(source, null, pinned.origin, pinned.origin.ref, pinned.origin.ref);
    if (registry.matches(source)) return registry.canUpgrade(source);
    return canUpgradeCatalogSource(source, selected, entry);
  };
  const installSource = createExtensionSourceInstaller({
    deps,
    install,
    catalogEntry,
    developmentCatalogEntry: async (name) => selectExtensionCatalogEntry(await sourceCatalog(), name),
    releaseRefFor: catalogReleaseRef,
  });

  type InstalledSource = NonNullable<Awaited<ReturnType<ExtensionService["getInstalledSource"]>>>;
  type ExistingInstance = NonNullable<Awaited<ReturnType<ExtensionService["getProjectExtensionInstance"]>>>;
  const resolveUpgradeInput = async (
    projectId: string | undefined,
    existing: Pick<ExistingInstance, "installedSource">,
    repoPath?: string,
  ): Promise<InstallExtensionSourceInput> => {
    const { installedSource } = existing;
    await deps.extensionService.assertInstalledSourceChoice(installedSource.id);
    const selected = registry.isCustom(installedSource) ? undefined : await catalog();
    const entry = selected && installedCatalogEntry(selected, installedSource);
    if (entry === null)
      throw new ExtensionUpgradeUnavailableError("Multiple catalog entries match the installed Git origin.");
    const parsed = parseExtensionSourceRef(installedSource.source_ref);
    const pinned = signedRegistryEntry(installedSource, selected, entry);
    const registrySource = pinned
      ? undefined
      : await registry.upgradeTarget(installedSource, recordedGitCatalogEntry(entry, parsed));
    if (!registrySource && !(await canUpgrade(installedSource, selected)))
      throw new ExtensionUpgradeUnavailableError("This extension is already up to date.");
    const destination = await extensionUpgradeDestination(deps, projectId, installedSource, repoPath);
    if (registrySource)
      return {
        source: registrySource.id,
        registrySource,
        ...destination,
        installName: installedSource.install_name,
        force: true,
        retainBackup: true,
      };
    if (entry)
      return catalogUpgradeInput(
        deps.release,
        entry,
        installedSource.install_name,
        installedSource.extension_id,
        destination,
      );
    if (parsed && deps.release?.ref)
      return recordedOriginInput({
        installName: installedSource.install_name,
        origin: { url: parsed.url, path: parsed.path },
        hostReleaseRef: deps.release.ref,
        identity: installedSource.extension_id,
        destination,
      });
    throw new ExtensionUpgradeUnavailableError(`No upgrade origin for extension: ${installedSource.install_name}`);
  };

  const registerInstalledUpgrade = async (source: InstalledSource, installed: Awaited<ReturnType<typeof install>>) => {
    await installUpgradedPackMembers(
      installed.metadata.extensionPack ? await enabledPackProjectIds(deps.extensionService, source.id) : [],
      installed,
      deps.installPackMembers,
    );
    const origin = parseExtensionSourceRef(installed.source.ref ?? null);
    const installedSource = await deps.extensionService.registerInstalledSource({
      installName: installed.installName,
      ...toExtensionEnableInput(installed),
    });
    if (origin) releaseCommits.invalidate(origin);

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
    const local = await separateLocalProvider(projectId, existing);
    const fingerprint = await localUpgradeFingerprint(existing, local, catalog, deps.home);
    const input = await resolveUpgradeInput(projectId, existing);
    if (fingerprint && input.upgradeBase) input.upgradeBase.rememberedFingerprint = fingerprint;
    return registerUpgrade(existing, await install(input));
  };

  return {
    extensionApiMode,
    canUpgrade,
    getCatalog: catalog,
    enabled: true,
    installSource,
    releaseRef: deps.release?.ref,
    registry: deps.release?.source === "registry" ? deps.release.ref.slice(4) : undefined,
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
