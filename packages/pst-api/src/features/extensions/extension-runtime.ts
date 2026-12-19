import { runExtensionPreparation } from "./extension-preparation";
import "./extension-preparation";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { ExtensionDiagnostic, ExtensionHostCapabilities, ExtensionsCheckResponse } from "pstdio-api-contracts";
import {
  canonicalExtensionId,
  canonicalInstallName,
  type ExtensionApiMode,
  legacyExtensionApi,
} from "pstdio-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  checkExtensionHostCompatibility,
  collectConventionDiagnostics,
  dashboardExtensionHostCapabilities,
  isPreparationHost,
  loadExtensionPackage,
  normalizeExtensionSources,
  type PackageManifest,
  type PreparedExtensionRevision,
  type ExtensionDiagnostic as RuntimeExtensionDiagnostic,
  readAcceptedRevision,
  readPackageManifestMetadata,
  remapPackageAssets,
} from "pstdio-extensions";
import { createWorkbenchExtensionMetadata } from "pstdio-extensions/workbench";
import { loadAcceptedExtensionSource } from "./accepted-extension-source";
import {
  toCheckArtifactMounts,
  toCheckFileIconThemes,
  toCheckHooks,
  toCheckMiddlewares,
  toCheckSchedules,
  toCheckSkills,
  toCheckTemplates,
  toCheckThemes,
} from "./check-from-runtime";
import { emptyCheck } from "./empty-extension-check";
import { addDiagnostic, isRecord, type UnknownRecord } from "./extension-diagnostics";
import { mergeCheck } from "./merge-checks";

export { hashExtensionSourceAsync } from "./extension-preparation";
export { hashExtensionSource } from "./hash-extension-source";

export type ExtensionMetadata = {
  id: string;
  name: string;
  displayName: string;
  version: string;
  description?: string;
  icon?: string;
  enginesPstdio: string;
  extensionPack?: string[];
  pstdio?: PackageManifest["pstdio"];
};

export type LoadedExtension = {
  definition: UnknownRecord;
  manifest: UnknownRecord;
  metadata: ExtensionMetadata;
  diagnostics: RuntimeExtensionDiagnostic[];
  preparedRevision?: PreparedExtensionRevision;
};

export type LoadedExtensionSnapshot = {
  loaded: LoadedExtension;
  loadKey: string;
};

type CheckExtensionHostOptions = {
  hostCapabilities?: ExtensionHostCapabilities | null;
  preparedRevision?: PreparedExtensionRevision;
  extensionApiMode?: ExtensionApiMode;
};

const manifestSnapshot = (metadata: ExtensionMetadata, definition: UnknownRecord): UnknownRecord => ({
  id: metadata.id,
  name: metadata.name,
  displayName: metadata.displayName,
  version: metadata.version,
  description: metadata.description,
  icon: metadata.icon,
  enginesPstdio: metadata.enginesPstdio,
  ...(metadata.extensionPack ? { extensionPack: metadata.extensionPack } : {}),
  ...(metadata.pstdio ? { pstdio: metadata.pstdio } : {}),
  artifactMounts: Object.keys((definition.artifactMounts as UnknownRecord | undefined) ?? {}),
  themes: Object.keys((definition.themes as UnknownRecord | undefined) ?? {}),
  fileIconThemes: Object.keys((definition.fileIconThemes as UnknownRecord | undefined) ?? {}),
  commands: Object.keys((definition.commands as UnknownRecord | undefined) ?? {}),
  hooks: Object.keys((definition.hooks as UnknownRecord | undefined) ?? {}),
  middlewares: Object.keys((definition.middlewares as UnknownRecord | undefined) ?? {}),
  views: Array.isArray(definition.views) ? definition.views : [],
  navigationItems: Array.isArray(definition.navigationItems) ? definition.navigationItems : [],
  navigationTrees: Array.isArray(definition.navigationTrees) ? definition.navigationTrees : [],
  placements: Array.isArray(definition.placements) ? definition.placements : [],
  commandPaletteResources: Object.keys((definition.commandPaletteResources as UnknownRecord | undefined) ?? {}),
  modes: Array.isArray(definition.modes) ? definition.modes : [],
  schedules: Array.isArray(definition.schedules) ? definition.schedules : [],
  skills: Array.isArray(definition.skills) ? definition.skills : [],
  templates: Array.isArray(definition.templates) ? definition.templates : [],
});

export const loadExtensionSource = async (
  sourcePath: string,
  options: {
    accepted?: boolean;
    preparedRevision?: PreparedExtensionRevision;
    extensionApiMode?: ExtensionApiMode;
  } = {},
) => {
  const extensionApiMode = options.extensionApiMode ?? legacyExtensionApi;
  const load = async (
    accepted: PreparedExtensionRevision | null,
    markAccepting?: (revision: PreparedExtensionRevision) => void,
  ) => {
    const diagnostics: RuntimeExtensionDiagnostic[] = [];
    const loaded = await loadExtensionPackage({ path: sourcePath, sourceKind: "local_path" }, diagnostics, {
      preparedRevision: options.preparedRevision ?? accepted ?? undefined,
      immutableAssets: true,
      extensionApiMode,
    });
    if (options.accepted && loaded?.preparedRevision && !diagnostics.some((d) => d.severity === "error") && !accepted) {
      markAccepting?.(loaded.preparedRevision);
      await acceptPreparedRevision(sourcePath, loaded.preparedRevision, { expectedId: null });
    }

    if (!loaded) {
      const first = diagnostics[0];
      throw new Error(first?.message ?? `Failed to load extension at ${sourcePath}`);
    }

    return toLoadedExtension(loaded, diagnostics);
  };
  if (!options.accepted) return load(null);
  if (options.preparedRevision) return load(await readAcceptedRevision(sourcePath, extensionApiMode));
  return loadAcceptedExtensionSource(sourcePath, load, extensionApiMode);
};

export const readExtensionSourceMetadata = (sourcePath: string) => {
  const { manifest, diagnostics } = readPackageManifestMetadata(sourcePath);
  if (!manifest) {
    const first = diagnostics[0];
    throw new Error(first?.message ?? `Failed to read extension metadata at ${sourcePath}`);
  }

  const metadata: ExtensionMetadata = {
    id: canonicalExtensionId(manifest.id),
    name: canonicalExtensionId(manifest.id) === manifest.id ? manifest.name : canonicalInstallName(manifest.id),
    displayName: manifest.displayName ?? manifest.name,
    version: manifest.version,
    description: manifest.description,
    icon: manifest.icon,
    enginesPstdio: manifest.enginesPstdio,
    extensionPack: manifest.extensionPack,
    pstdio: manifest.pstdio,
  };

  return {
    definition: {},
    manifest: manifestSnapshot(metadata, {}),
    metadata,
    diagnostics,
  } satisfies LoadedExtension;
};

const toLoadedExtension = (
  loaded: NonNullable<Awaited<ReturnType<typeof loadExtensionPackage>>>,
  diagnostics: RuntimeExtensionDiagnostic[],
) => {
  const definition = (loaded.definition ?? {}) as UnknownRecord;
  if (!isRecord(definition)) {
    throw new Error(`Extension default export must be an object: ${loaded.sourcePath}`);
  }

  const metadata: ExtensionMetadata = {
    id: canonicalExtensionId(loaded.manifest.id),
    name:
      canonicalExtensionId(loaded.manifest.id) === loaded.manifest.id
        ? loaded.manifest.name
        : canonicalInstallName(loaded.manifest.id),
    displayName: loaded.manifest.displayName ?? loaded.manifest.name,
    version: loaded.manifest.version,
    description: loaded.manifest.description,
    icon: loaded.manifest.icon,
    enginesPstdio: loaded.manifest.enginesPstdio,
    extensionPack: loaded.manifest.extensionPack,
    pstdio: loaded.manifest.pstdio,
  };

  return {
    definition,
    manifest: remapPackageAssets(
      manifestSnapshot(metadata, definition),
      loaded.packagePath,
      loaded.originalPackagePath ?? loaded.packagePath,
    ) as UnknownRecord,
    metadata,
    diagnostics,
    ...(loaded.preparedRevision ? { preparedRevision: loaded.preparedRevision } : {}),
  } satisfies LoadedExtension;
};

const addRuntimeDiagnostics = (
  check: ExtensionsCheckResponse,
  diagnostics: Array<ExtensionDiagnostic | RuntimeExtensionDiagnostic>,
) => {
  for (const diagnostic of diagnostics) {
    addDiagnostic(check, {
      code: diagnostic.code,
      message: diagnostic.message,
      severity: diagnostic.severity,
      sourcePath: diagnostic.sourcePath,
      extensionId: diagnostic.extensionId,
      commandId: diagnostic.commandId,
      metadata: diagnostic.metadata,
    });
  }
};

const populateCheckFromRuntime = (
  check: ExtensionsCheckResponse,
  runtime: ReturnType<typeof normalizeExtensionSources>,
  options: CheckExtensionHostOptions = {},
) => {
  const { diagnostics: _runtimeDiagnostics, ...metadata } = createWorkbenchExtensionMetadata({
    runtime,
    resolveWebview: ({ webview }) => ({ ...webview, runtimeUrl: "", moduleUrl: "" }),
  });
  Object.assign(check, metadata);
  check.middlewares.push(...toCheckMiddlewares(runtime.middlewares));
  check.hooks.push(...toCheckHooks(runtime.hooks));
  check.schedules.push(...toCheckSchedules(runtime.schedules));
  check.artifactMounts.push(...toCheckArtifactMounts(runtime.artifactMounts));
  check.themes.push(...toCheckThemes(runtime.themes));
  check.fileIconThemes.push(...toCheckFileIconThemes(runtime.fileIconThemes));
  check.templates.push(...toCheckTemplates(runtime.templates));
  check.skills.push(...toCheckSkills(runtime.skills));
  const hostCompatibility = checkExtensionHostCompatibility(
    runtime,
    options.hostCapabilities === undefined ? dashboardExtensionHostCapabilities : options.hostCapabilities,
  );
  check.hostCompatibility = hostCompatibility;
  addRuntimeDiagnostics(check, hostCompatibility.diagnostics);
};

export const checkExtensionSource = async (
  sourcePath: string,
  extensionsRoot: string,
  options: CheckExtensionHostOptions = {},
) => {
  if (isPreparationHost)
    return runExtensionPreparation<{ check: ExtensionsCheckResponse; loaded: LoadedExtension | null }>("source.check", {
      sourcePath,
      extensionsRoot,
      options,
    });
  return checkLocalSource(sourcePath, extensionsRoot, options);
};

type CheckSource = Parameters<typeof normalizeExtensionSources>[0][number];
const checkLocalSource = async (
  sourcePath: string,
  extensionsRoot: string,
  options: CheckExtensionHostOptions,
  sources?: CheckSource[],
) => {
  const check = emptyCheck(extensionsRoot, existsSync(extensionsRoot), options.hostCapabilities);
  const diagnostics: RuntimeExtensionDiagnostic[] = [];
  const source = await loadExtensionPackage({ path: sourcePath, sourceKind: "local_path" }, diagnostics, {
    immutableAssets: true,
    preparedRevision: options.preparedRevision,
    extensionApiMode: options.extensionApiMode ?? legacyExtensionApi,
  });

  if (!source) {
    addRuntimeDiagnostics(check, diagnostics);
    return { check, loaded: null };
  }

  try {
    const loaded = toLoadedExtension(source, diagnostics);
    const runtime = normalizeExtensionSources([source], [], { isolatedSource: true });
    populateCheckFromRuntime(check, runtime, options);
    for (const extension of check.extensions)
      extension.sourcePath = join(sourcePath, relative(source.packagePath, source.sourcePath));
    addRuntimeDiagnostics(check, loaded.diagnostics);
    addRuntimeDiagnostics(check, runtime.diagnostics);
    // Convention checks (icon names, contribution id casing, dangling command
    // references) report authoring problems the schemas cannot catch.
    addRuntimeDiagnostics(check, collectConventionDiagnostics(runtime));
    sources?.push(source);
    return { check, loaded };
  } catch (error) {
    const fallback = collectFallbackMetadata(sourcePath);
    if (fallback) {
      check.extensions.push({
        id: fallback.id,
        name: fallback.name,
        displayName: fallback.displayName,
        version: fallback.version,
        description: fallback.description,
        sourcePath,
      });
    }
    addDiagnostic(check, {
      code: "extension_load_failed",
      message: error instanceof Error ? error.message : String(error),
      severity: "error",
      sourcePath,
      extensionId: fallback?.id,
    });
    return { check, loaded: null };
  }
};

const collectFallbackMetadata = (sourcePath: string) => {
  const { manifest } = readPackageManifestMetadata(sourcePath);
  if (!manifest) return null;
  return {
    id: canonicalExtensionId(manifest.id),
    name: canonicalExtensionId(manifest.id) === manifest.id ? manifest.name : canonicalInstallName(manifest.id),
    displayName: manifest.displayName ?? manifest.name,
    version: manifest.version,
    description: manifest.description,
  };
};

export const checkExtensionsRoot = async (path: string, options?: CheckExtensionHostOptions) =>
  (await checkExtensionRoots([path], options))[0]!;

export const checkExtensionRoots = async (
  paths: string[],
  options: CheckExtensionHostOptions & { projectFolder?: string; isolatedSource?: boolean } = {},
) => {
  if (isPreparationHost)
    return runExtensionPreparation<ExtensionsCheckResponse[]>("source.check-roots", { paths, options });
  const checks = paths.map((path) => emptyCheck(path, existsSync(path), options.hostCapabilities));
  const sources: CheckSource[] = [];
  for (const check of checks) {
    if (!check.extensionsRootExists) continue;
    const root = check.extensionsRoot;
    const directories = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of directories) {
      const result = await checkLocalSource(join(root, entry.name), root, options, sources);
      mergeCheck(check, result.check);
    }
  }

  if (!sources.some((source) => source.definition?.boardLanes !== undefined)) return checks;
  const combined = normalizeExtensionSources(sources, [], options);
  // Only the effective provider owns the lane when the repo overrides a user install.
  const owners = new Map(
    combined.extensions.map((ext) => [ext.id, dirname(ext.originalPackagePath ?? ext.packagePath)]),
  );
  for (const check of checks) {
    const owns = (id: string) => owners.get(id) === check.extensionsRoot;
    check.boardLanes = combined.boardLanes?.filter((lane) => owns(lane.extensionId));
    for (const diagnostic of combined.diagnostics) {
      if (diagnostic.code !== "invalid_board_lane" || diagnostic.severity !== "warning") continue;
      if (diagnostic.extensionId && owns(diagnostic.extensionId))
        addRuntimeDiagnostics(check, [{ ...diagnostic, severity: "error" }]);
    }
  }
  return checks;
};

export { formatExtensionsCheck } from "pstdio-extensions/authoring";
