import { join } from "node:path";
import type { ExtensionRelease } from "../app-config";
import type { ExtensionCatalogEntry } from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

export type UpgradeDestination = {
  installedSourcePath: string;
  upgradeFromVersion: string | null;
  upgradeBase: NonNullable<InstallExtensionSourceInput["upgradeBase"]>;
  repoPath?: string;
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
