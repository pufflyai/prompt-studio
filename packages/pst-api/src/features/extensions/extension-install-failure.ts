import { basename, dirname } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { ExtensionRegistryError, ExtensionRegistryUnavailableError } from "pstdio-extensions/distribution";
import { GitUnavailableError } from "pstdio-wt";
import { ExtensionNameConflictError, ProjectNotFoundError } from "../../services/extension-service";
import { ExtensionUpgradeUnavailableError } from "../../services/extension-upgrade-unavailable-error";
import { AlwaysEnabledExtensionError } from "./always-on-extensions";
import { checkExtensionSource, hashExtensionSource } from "./extension-runtime";
import { ExtensionUpgradeNeedsReviewError } from "./extension-upgrade-baseline";
import { SourceError } from "./github-git";
import {
  ExtensionAlreadyInstalledError,
  ExtensionValidationFailedError,
  formatAlreadyInstalledMessage,
  RepoScopedExtensionNeedsProjectFolderError,
} from "./install-extension-source";
import { InvalidExtensionFolderError } from "./local-extension-folder";

const existingSource = async (targetPath: string, extensionApiMode: ExtensionApiMode) => {
  const { check, loaded } = await checkExtensionSource(targetPath, dirname(targetPath), { extensionApiMode });
  if (!loaded) return { targetPath };
  const metadata = loaded;
  return {
    check,
    installName: basename(targetPath),
    metadata: metadata.metadata,
    manifest: metadata.manifest,
    sourceHash: hashExtensionSource(targetPath),
    targetPath,
    source: { kind: "local", path: targetPath },
  };
};

export const extensionInstallFailure = async (
  error: unknown,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (error instanceof AlwaysEnabledExtensionError)
    return { body: { error: error.message, code: "extension_managed" }, status: 403 as const };
  if (error instanceof SourceError)
    return { body: { error: error.message, code: error.code, details: error.details }, status: error.status };
  if (
    error instanceof ExtensionUpgradeNeedsReviewError ||
    (error instanceof Error && error.name === "ExtensionUpgradeLocalEditsError")
  )
    return { body: { error: error.message, code: "extension_target_changed" }, status: 409 as const };
  if (error instanceof GitUnavailableError)
    return { body: { error: error.message, code: "git_unavailable" }, status: 409 as const };
  if (
    error instanceof ExtensionRegistryUnavailableError ||
    (error instanceof Error && error.name === "ExtensionRegistryUnavailableError")
  )
    return { body: { error: error.message, code: "registry_unavailable" }, status: 503 as const };
  if (error instanceof ExtensionRegistryError || (error instanceof Error && error.name === "ExtensionRegistryError"))
    return { body: { error: error.message }, status: 400 as const };
  if (error instanceof InvalidExtensionFolderError) return { body: { error: error.message }, status: 400 as const };
  if (error instanceof ProjectNotFoundError) return { body: { error: error.message }, status: 404 as const };
  if (error instanceof ExtensionAlreadyInstalledError)
    return {
      body: {
        error: formatAlreadyInstalledMessage(error),
        code: "extension_already_installed",
        source: await existingSource(error.targetPath, extensionApiMode),
      },
      status: 409 as const,
    };
  if (error instanceof RepoScopedExtensionNeedsProjectFolderError)
    return {
      body: { error: error.message, code: "extension_project_folder_required" },
      status: 409 as const,
    };
  if (error instanceof ExtensionValidationFailedError)
    return {
      body: { error: error.firstError, code: "extension_invalid", diagnostics: error.diagnostics },
      status: 422 as const,
    };
  if (error instanceof ExtensionNameConflictError || error instanceof ExtensionUpgradeUnavailableError)
    return {
      body: { error: error.message },
      status: 409 as const,
    };
  return null;
};
