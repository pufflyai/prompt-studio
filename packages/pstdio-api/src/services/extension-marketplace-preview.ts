import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ExtensionCatalogEntry } from "../features/extensions/extension-catalog";
import {
  type InstallExtensionSourceInput,
  type InstalledExtensionSource,
  resolvePstdioHome,
} from "../features/extensions/install-extension-source";
import type { ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";
import type { createRegistryExtensionSource } from "./registry-extension-source";

export const createExtensionMarketplacePreview = (input: {
  deps: ExtensionUpgradeServiceDeps;
  install: (input: InstallExtensionSourceInput) => Promise<InstalledExtensionSource>;
  registry: ReturnType<typeof createRegistryExtensionSource>;
  requireCatalogEntry: (installName: string) => Promise<ExtensionCatalogEntry>;
  releaseRefFor: (entry: ExtensionCatalogEntry) => string;
}) => {
  const { deps, install, registry, requireCatalogEntry, releaseRefFor } = input;
  const previewSources = new Map<string, ReturnType<typeof install>>();
  return async (installName: string) => {
    const entry = await requireCatalogEntry(installName);
    if (deps.release?.source === "registry" && entry.origin.ref === "{hostRelease}" && entry.extensionId) {
      return registry.installCatalog(entry, {
        env: {
          ...process.env,
          PSTDIO_HOME: join(resolvePstdioHome({ env: process.env }), "cache", "extension-previews"),
        },
        installName,
        force: true,
      });
    }
    const releaseRef = releaseRefFor(entry);
    const key = JSON.stringify([
      installName,
      entry.extensionId,
      entry.origin.url,
      entry.origin.path,
      entry.origin.ref,
      releaseRef,
    ]);
    const existing = previewSources.get(key);
    if (existing) return existing;

    // A cached result keeps its target path even after a later catalog moves the same name.
    const previewHome = join(
      resolvePstdioHome({ env: process.env }),
      "cache",
      "extension-catalog",
      createHash("sha256").update(key).digest("hex"),
    );
    const workspaceSource = deps.release?.source === "workspace" && entry.origin.ref === "{hostRelease}";
    const source =
      workspaceSource && deps.release?.source === "workspace"
        ? join(deps.release.root, entry.origin.path)
        : installName;
    const preview = install({
      env: { ...process.env, PSTDIO_HOME: previewHome },
      source,
      installName,
      force: true,
      ...(workspaceSource
        ? { skipInstall: true }
        : {
            ref: releaseRef,
            hostReleaseRef: deps.release?.ref,
            originSource: { kind: "release", origin: entry.origin },
            expectedIdentity: entry.extensionId,
          }),
      repoPath: join(previewHome, "repo"),
      reuseInstalledDependencies: true,
    }).catch((error) => {
      if (previewSources.get(key) === preview) previewSources.delete(key);
      throw error;
    });
    previewSources.set(key, preview);
    return preview;
  };
};
