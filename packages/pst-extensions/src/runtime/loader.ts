import { join } from "node:path";
import type { ExtensionSourceKind } from "@pstdio/sdk/extensions";
import {
  type ExtensionApiMode,
  extensionApiIdentity,
  type HostExtensionDefinition,
  legacyExtensionApi,
  recordsExtensionApi,
  sameExtensionApi,
} from "pst-api-contracts/extension-host";
import { remapPackageAssets } from "../artifacts/remap-package-assets";
import type { ExtensionDiagnostic } from "../types/runtime";
import { loadBackendDefinition } from "./backend-process/backend-workers";
import { hydrateBackendDefinition, type PrepareBackendRuntime } from "./backend-process/hydrate";
import { createDiagnostic } from "./diagnostics";
import { discoverExtensionPackages } from "./discovery";
import {
  type ExtensionApiProvider,
  getExtensionApiVersionError,
  type PackageManifest,
  readPackageManifestMetadata,
  unavailableManifestLoadKey,
} from "./package-manifest";
import { PreparationUnavailableError } from "./preparation-error";
import { inspectRevisionInputs } from "./prepare-revision";
import { retainPreparedRevision } from "./prepared-cache";
import {
  canRebuildAdoptedSource,
  type PreparedExtensionRevision,
  prepareExtensionRevision,
  rebuildAdoptedSource,
} from "./prepared-revision";

export type LoadedExtensionSource = {
  /** Path to the extension's package.json directory. */
  packagePath: string;
  originalPackagePath?: string;
  /** Resolved entry path (from manifest.main). */
  sourcePath: string;
  sourceKind: ExtensionSourceKind;
  manifest: PackageManifest;
  /**
   * Contributions module. Empty when the API is incompatible or `main` failed to import; the diagnostic explains
   * why. Identity (`manifest.*`) is still surfaced so the dashboard can render the
   * broken extension instead of dropping it.
   */
  definition: HostExtensionDefinition;
  extensionApiMode?: ExtensionApiMode;
  retainBackend?: () => () => void;
  preparedRevision?: PreparedExtensionRevision;
};

export type ExtensionPackageRef = {
  /** Path to the extension's package directory. */
  path: string;
  sourceKind?: ExtensionSourceKind;
};

export type LoadExtensionSourcesOptions = {
  /** Directories that contain extension folders (each with a `package.json`). */
  extensionRoots?: Array<{ path: string; sourceKind?: ExtensionSourceKind }>;
  /** Explicit extension packages to load. */
  extensionPackages?: ExtensionPackageRef[];
  /** Who compares `engines.pstdio` with this extension API version. Defaults to the host. */
  apiProvider?: ExtensionApiProvider;
  extensionApiMode?: ExtensionApiMode;
  retainBackend?: () => () => void;
  preparedRevision?: PreparedExtensionRevision;
  immutableAssets?: boolean;
  definitionOnly?: boolean;
  prepareRuntime?: (path: string, revision: PreparedExtensionRevision) => PrepareBackendRuntime | undefined;
};

let loadCounter = 0;
// Counts definition loads, whether the revision's cache or a worker supplied the definition. Worker
// reads alone are counted by readBackendDefinitionReadCount.
export const readExtensionLoadCount = () => loadCounter;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const formatImportError = (error: unknown, fallback: string) => {
  if (error instanceof Error) return error.message;
  // Bun throws a ResolveMessage (not an Error) when a bare import cannot be resolved;
  // surface its message instead of the opaque fallback path.
  if (isRecord(error) && typeof error.message === "string" && error.message.length > 0) return error.message;
  const message = String(error);
  return message === "[object Object]" ? fallback : message;
};

// The host never imports an entry. A worker evaluates it and reports data and handler references.
const loadDefinition = async (
  packagePath: string,
  revision: PreparedExtensionRevision,
  options: {
    definitionOnly?: boolean;
    prepareRuntime?: (revision: PreparedExtensionRevision) => PrepareBackendRuntime | undefined;
  },
) => {
  loadCounter += 1;
  const {
    definition: reported,
    acquire,
    retain,
  } = await loadBackendDefinition(packagePath, revision, options.definitionOnly);
  const prepareRuntime =
    !options.definitionOnly && isRecord(reported) && Array.isArray(reported.harnesses) && reported.harnesses.length > 0
      ? options.prepareRuntime?.(revision)
      : undefined;
  return { definition: hydrateBackendDefinition(reported, acquire, prepareRuntime) as Record<string, unknown>, retain };
};

// Synchronous authoring API. The running host uses inspectExtensionLoadKey in its worker.
export const extensionLoadKey = (packagePath: string, extensionApiMode: ExtensionApiMode = recordsExtensionApi) => {
  const unavailable = unavailableManifestLoadKey(packagePath, { extensionApiMode });
  if (unavailable) return unavailable;
  try {
    return inspectRevisionInputs(packagePath, undefined, extensionApiMode).loadKey;
  } catch (error) {
    return `manifest-${JSON.stringify(error instanceof Error ? error.message : error)}`;
  }
};

const preparedApiError = (revision: PreparedExtensionRevision | undefined, mode: ExtensionApiMode) => {
  if (!revision || canRebuildAdoptedSource(revision, mode)) return null;
  const prepared = revision.extensionApiMode ?? legacyExtensionApi;
  return !sameExtensionApi(prepared, mode)
    ? `Prepared extension targets API ${extensionApiIdentity(prepared)}; this provider exposes ${extensionApiIdentity(mode)}. Review the source and use Reload to accept it.`
    : null;
};

const loadManifest = (path: string, revision?: PreparedExtensionRevision) => {
  if (!revision) return readPackageManifestMetadata(path);
  return {
    manifest: revision.manifest,
    entryPath: join(path, revision.manifest.main),
    diagnostics: revision.diagnostics,
  };
};

export const loadExtensionPackage = async (
  pkg: ExtensionPackageRef,
  diagnostics: ExtensionDiagnostic[],
  options: {
    apiProvider?: ExtensionApiProvider;
    extensionApiMode?: ExtensionApiMode;
    retainBackend?: () => () => void;
    preparedRevision?: PreparedExtensionRevision;
    immutableAssets?: boolean;
    definitionOnly?: boolean;
    prepareRuntime?: (revision: PreparedExtensionRevision) => PrepareBackendRuntime | undefined;
  } = {},
): Promise<LoadedExtensionSource | null> => {
  const { manifest, entryPath, diagnostics: manifestDiagnostics } = loadManifest(pkg.path, options.preparedRevision);
  diagnostics.push(...manifestDiagnostics);

  if (!manifest || !entryPath) return null;

  const sourceKind = pkg.sourceKind ?? "local_path";
  const extensionApiMode = options.extensionApiMode ?? recordsExtensionApi;
  let definition: HostExtensionDefinition = {};

  // Incompatible tools keep their identity for recovery without importing their code.
  const versionError =
    getExtensionApiVersionError(manifest.name, manifest.enginesPstdio, options) ??
    preparedApiError(options.preparedRevision, extensionApiMode);
  if (versionError) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_unsupported_api_version",
        message: versionError,
        sourcePath: join(pkg.path, "package.json"),
        extensionId: manifest.id,
      }),
    );
    return { packagePath: pkg.path, sourcePath: entryPath, sourceKind, manifest, definition, extensionApiMode };
  }

  let retainBackend: LoadedExtensionSource["retainBackend"];
  let preparedRevision = options.preparedRevision;
  try {
    // This preparation supplies live callbacks, even when a background registry
    // initiated the load. Readers must not repeatedly retire the import they await.
    preparedRevision ??= await prepareExtensionRevision(pkg.path, {
      apiProvider: options.apiProvider,
      extensionApiMode,
      priority: "requested",
    });
    if (canRebuildAdoptedSource(preparedRevision, extensionApiMode))
      preparedRevision = await rebuildAdoptedSource(pkg.path, preparedRevision, extensionApiMode);
    await retainPreparedRevision(preparedRevision);
    const loaded = await loadDefinition(pkg.path, preparedRevision, options);
    definition = (
      options.immutableAssets
        ? loaded.definition
        : remapPackageAssets(loaded.definition, preparedRevision.packagePath, pkg.path)
    ) as HostExtensionDefinition;
    retainBackend = loaded.retain;
  } catch (error) {
    if (error instanceof PreparationUnavailableError) throw error;
    const invalidExport = isRecord(error) && error.code === "invalid_default_export";
    diagnostics.push(
      createDiagnostic({
        code: invalidExport ? "invalid_default_export" : "extension_import_failed",
        message: invalidExport
          ? formatImportError(error, entryPath)
          : `Extension entry failed to import: ${formatImportError(error, entryPath)}`,
        sourcePath: entryPath,
        extensionId: manifest.id,
      }),
    );
  }

  return {
    packagePath: options.immutableAssets && preparedRevision ? preparedRevision.packagePath : pkg.path,
    originalPackagePath: pkg.path,
    sourcePath:
      options.immutableAssets && preparedRevision ? join(preparedRevision.packagePath, manifest.main) : entryPath,
    sourceKind,
    manifest,
    definition,
    extensionApiMode,
    retainBackend,
    preparedRevision,
  };
};

export const loadExtensionSources = async (options: LoadExtensionSourcesOptions = {}) => {
  const diagnostics: ExtensionDiagnostic[] = [];
  const sources: LoadedExtensionSource[] = [];

  const rootPackages =
    options.extensionRoots?.flatMap((root) =>
      discoverExtensionPackages(root.path).map((path) => ({ path, sourceKind: root.sourceKind ?? "local_path" })),
    ) ?? [];

  const explicitPackages = options.extensionPackages ?? [];

  const { prepareRuntime } = options;
  for (const pkg of [...rootPackages, ...explicitPackages]) {
    const loaded = await loadExtensionPackage(pkg, diagnostics, {
      apiProvider: options.apiProvider,
      extensionApiMode: options.extensionApiMode,
      preparedRevision: options.preparedRevision,
      immutableAssets: options.immutableAssets,
      definitionOnly: options.definitionOnly,
      prepareRuntime: prepareRuntime && ((revision) => prepareRuntime(pkg.path, revision)),
    });
    if (loaded) sources.push(loaded);
  }

  return { sources, diagnostics };
};
