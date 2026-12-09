import { join } from "node:path";
import type { ExtensionRelease } from "../app-config";
import {
  type ExtensionCatalog,
  type ExtensionCatalogEntry,
  selectExtensionCatalogEntry,
} from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import { isVerifiedSignedCatalog } from "../features/extensions/signed-catalog-cache";
import { parseExtensionSourceRef } from "./extension-source-ref";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

export type UpgradeDestination = {
  installedSourcePath: string;
  upgradeFromVersion: string | null;
  upgradeBase: NonNullable<InstallExtensionSourceInput["upgradeBase"]>;
  repoPath?: string;
};

/** A null result blocks an ambiguous signed origin from falling back to the host release. */
export const installedCatalogEntry = (
  catalog: ExtensionCatalog,
  source: { install_name: string; extension_id?: string; source_ref: string | null },
) => {
  if (!isVerifiedSignedCatalog(catalog)) return selectExtensionCatalogEntry(catalog, source.install_name);
  const known = catalog.extensions.find(
    (entry) => entry.extensionId !== undefined && entry.extensionId === source.extension_id,
  );
  const named = known ?? selectExtensionCatalogEntry(catalog, source.install_name);
  if (named) return named;
  const recorded = parseExtensionSourceRef(source.source_ref);
  if (!recorded) return undefined;
  const matches = catalog.extensions.filter(
    (entry) => !entry.extensionId && entry.origin.url === recorded.url && entry.origin.path === recorded.path,
  );
  return matches.length > 1 ? null : matches[0];
};

export const upgradeRef = (entry: ExtensionCatalogEntry | undefined, release: ExtensionRelease | null) =>
  entry && entry.origin.ref !== "{hostRelease}" ? entry.origin.ref : release?.ref;

export const releaseRefFor = (entry: ExtensionCatalogEntry, release: ExtensionRelease | null) => {
  const ref = upgradeRef(entry, release);
  if (ref !== undefined) return ref;
  throw new ExtensionUpgradeUnavailableError("This extension requires a Prompt Studio host release ref.");
};

export const catalogUpgradeInput = (
  release: ExtensionRelease | null,
  entry: ExtensionCatalogEntry,
  installName: string,
  identity: string,
  destination: UpgradeDestination,
): InstallExtensionSourceInput => {
  const options = {
    installName,
    ...destination,
    force: true,
    retainBackup: true,
  };
  if (entry.origin.kind === "registry")
    return { ...options, source: entry.origin.path, registrySource: { url: entry.origin.url, id: entry.origin.path } };
  if (release?.source === "registry" && entry.origin.ref === "{hostRelease}" && entry.extensionId) {
    return {
      ...options,
      source: entry.extensionId,
      registrySource: { url: release.ref.slice(4), id: entry.extensionId },
    };
  }
  const workspaceSource = release?.source === "workspace" && entry.origin.ref === "{hostRelease}";
  const source =
    workspaceSource && release?.source === "workspace" ? join(release.root, entry.origin.path) : installName;
  return {
    source,
    ...options,
    ...(workspaceSource ? { skipInstall: true } : { hostReleaseRef: release?.ref }),
    ...(!workspaceSource && {
      ref: releaseRefFor(entry, release),
      originSource: { kind: "release" as const, origin: entry.origin },
      ...(entry.origin.url.startsWith("https:") && { expectedIdentity: identity }),
    }),
    reuseInstalledDependencies: true,
  };
};

export const recordedOriginInput = (input: {
  installName: string;
  origin: { url: string; path: string };
  hostReleaseRef: string;
  identity: string;
  destination: UpgradeDestination;
}) =>
  ({
    source: input.installName,
    installName: input.installName,
    ...input.destination,
    force: true,
    retainBackup: true,
    ref: input.hostReleaseRef,
    hostReleaseRef: input.hostReleaseRef,
    ...(input.origin.url.startsWith("https:") ? { expectedIdentity: input.identity } : {}),
    originSource: { kind: "release", origin: { kind: "git", ...input.origin, ref: "{hostRelease}" } },
    reuseInstalledDependencies: true,
  }) satisfies InstallExtensionSourceInput;
