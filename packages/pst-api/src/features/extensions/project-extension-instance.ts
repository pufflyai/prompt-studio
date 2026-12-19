import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { ProjectExtensionInstance } from "pstdio-api-contracts";
import { gitSourceSchema } from "pstdio-api-contracts";
import { canonicalExtensionId, type ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import { getExtensionApiVersionError, readExtensionIcon } from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { resolvePstdioHome } from "pstdio-paths";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { parseLinkedFolderRef } from "./linked-folder-source";
import { requestedNames } from "./process-environment/credential-scope";
import { currentPackDetails } from "./retired-extensions";
import { isWebviewFailure, webviewFailures } from "./webview-failures";

// Uninstall can retain the database row to restore user data on reinstall.
export const hasInstalledSource = (record: { installedSource: { source_path: string } }) =>
  existsSync(record.installedSource.source_path);

export const publicExtensionVisibility = (extensionId: string | undefined, sourceRef?: string | null) =>
  extensionId && parseRegistrySourceRef(sourceRef)?.id === extensionId ? ("public" as const) : ("unknown" as const);

export const extensionSourceAuthor = (extensionId: string, sourceKind: string) => {
  const id = canonicalExtensionId(extensionId);
  if (sourceKind === "local_path") return { kind: "self" as const };
  return { kind: "publisher" as const, publisher: id.split(".")[0]! };
};

type InstanceLike = {
  id: string;
  scope_id: string;
  updated_at?: string;
  created_at?: string;
  display_name_override: string | null;
  enabled: boolean;
  config_json: unknown;
};

type InstalledSourceLike = {
  id: string;
  install_name: string;
  extension_id: string;
  display_name: string;
  source_path: string;
  source_kind: string;
  source_ref?: string | null;
  version: string | null;
  manifest_json: unknown;
  source_hash: string | null;
  status: "pending" | "loaded" | "error" | "missing" | "disabled";
  last_loaded_at: string | null;
  last_error_json: unknown;
};

const optionalString = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : undefined);
export const instanceIcon = (source: InstalledSourceLike, icon: unknown) => {
  try {
    return readExtensionIcon(source.source_path, optionalString(icon));
  } catch {
    // A missing source still appears in the installed list and uses the default icon.
    return undefined;
  }
};

export const compatibilityError = (
  installedSource: { install_name: string; manifest_json?: unknown },
  options: { upgradable?: boolean; extensionApiMode: ExtensionApiMode },
) => {
  const manifest = (installedSource.manifest_json ?? {}) as Record<string, unknown>;
  const name = optionalString(manifest.name) ?? installedSource.install_name;
  const declared = optionalString(manifest.enginesPstdio);
  if (!declared) return null;

  const message = getExtensionApiVersionError(name, declared, options);
  return message
    ? {
        code: "extension_manifest_unsupported_api_version",
        message,
      }
    : null;
};

// User-global sources live directly in `<pstdio home>/extensions`. The home folder is usually
// named `.pstdio` itself, so the repo pattern `<repo>/.pstdio/extensions/` alone would misread
// global installs as repo-local.
export const sourceScope = (sourcePath: string) => {
  const parent = dirname(resolve(sourcePath));
  if (parent === join(resolvePstdioHome({ env: process.env }), "extensions")) return "global" as const;
  return basename(parent) === "extensions" && basename(dirname(parent)) === ".pstdio"
    ? ("repo" as const)
    : ("global" as const);
};

// The package name follows the source's current manifest, so it can never drift from a stored copy.
export const nameFromSource = (installedSource: InstalledSourceLike) => {
  const manifest = (installedSource.manifest_json ?? {}) as Record<string, unknown>;
  return optionalString(manifest.name) ?? installedSource.install_name;
};

// Both the installed check and dashboard render one message for a failed
// instance. Keep the individual records intact for asset requests and repair.
const instanceError = (source: InstalledSourceLike) => {
  const error = source.last_error_json as Record<string, unknown> | null;
  const views = webviewFailures(error);
  if (!error || !views.length) return error ?? null;
  const causes = views.map((view) => `${view.webviewId} (${source.source_path}): ${view.message}`);
  if (!isWebviewFailure(error) && typeof error.message === "string") causes.unshift(error.message);
  return { ...error, message: causes.join("\n") };
};

/**
 * `diskSourceHash` is the hash of the folder as it is on disk right now. It differs from the
 * source's stored hash exactly when new source is waiting to be adopted. Callers that have not
 * scanned the folder pass nothing, which reports no update rather than guessing.
 */
export const toProjectExtensionInstance = (
  instance: InstanceLike,
  installedSource: InstalledSourceLike,
  diskSourceHash: string | null | undefined,
  options: { canUpgrade?: boolean; hasPublishedAlternative?: boolean; extensionApiMode: ExtensionApiMode },
): ProjectExtensionInstance => {
  const manifest = (installedSource.manifest_json ?? {}) as Record<string, unknown>;
  const incompatible = compatibilityError(installedSource, {
    upgradable: options.canUpgrade,
    extensionApiMode: options.extensionApiMode,
  });
  const processEnvironment = requestedNames(installedSource);
  const linkedFolder = parseLinkedFolderRef(installedSource.source_ref)?.path;
  return {
    id: instance.id,
    projectId: instance.scope_id,
    extensionId: installedSource.extension_id,
    installedExtensionId: installedSource.id,
    installName: installedSource.install_name,
    name: nameFromSource(installedSource),
    displayName: instance.display_name_override ?? installedSource.display_name,
    version: installedSource.version,
    description: optionalString(manifest.description),
    icon: instanceIcon(installedSource, manifest.icon),
    sourcePath: installedSource.source_path,
    gitSource: gitSourceSchema.safeParse(parseExtensionSourceRef(installedSource.source_ref ?? null)).data,
    scope: sourceScope(installedSource.source_path),
    author: extensionSourceAuthor(installedSource.extension_id, installedSource.source_kind),
    ownership: installedSource.source_kind === "local_path" ? "mine" : "unknown",
    visibility: publicExtensionVisibility(installedSource.extension_id, installedSource.source_ref),
    status: incompatible ? "error" : installedSource.status,
    instanceUpdatedAt: instance.updated_at,
    instanceCreatedAt: instance.created_at,
    lastLoadedAt: installedSource.last_loaded_at,
    lastError: incompatible ?? instanceError(installedSource),
    enabled: instance.enabled,
    config: (instance.config_json ?? {}) as Record<string, unknown>,
    canUpgrade: options.canUpgrade === true,
    hasPublishedAlternative: options.hasPublishedAlternative === true,
    updateAvailable: Boolean(
      diskSourceHash && installedSource.source_hash && diskSourceHash !== installedSource.source_hash,
    ),
    ...(linkedFolder ? { linkedFolder } : {}),
    ...(processEnvironment.length ? { processEnvironment } : {}),
    ...(Array.isArray(manifest.extensionPack)
      ? currentPackDetails(
          installedSource.extension_id,
          manifest.extensionPack.filter((id): id is string => typeof id === "string"),
        )
      : {}),
  };
};
