import { join, resolve, sep } from "node:path";
import { canonicalExtensionId, canonicalInstallName } from "pst-api-contracts/extension-host";
import type { ExtensionDiagnostic, ExtensionRuntime, NormalizedExtension } from "../../types/runtime";
import type { LoadedExtensionSource } from "../loader";
import { createAccumulator, createRegistryIndex } from "./accumulator";
import { registerAppearance } from "./appearance";
import { registerArtifactMounts } from "./artifact-mounts";
import { normalizeBoardLanes } from "./board-lanes";
import { registerCommandPaletteResources } from "./command-palette-resources";
import { registerCommands } from "./commands";
import { collectCompositionContributions, validateCompositionRelationships } from "./composition";
import { registerContent } from "./content";
import { validateExtensionDefinition } from "./definition";
import { registerHooks } from "./hooks";
import { registerExtension } from "./identity";
import { registerKeybindings } from "./keybindings";
import { registerMiddlewares } from "./middlewares";
import { registerModes } from "./modes";
import { validatePageNavigationTargets } from "./page-target-validation";
import { validatePageDefinitions } from "./page-validation";
import { registerPages } from "./pages";
import { validateParamOptions } from "./param-options";
import { registerProviders } from "./providers";
import { validateResourcePrefixes } from "./resource-prefixes";
import { normalizeResourcePresentations } from "./resource-presentations";
import { registerSchedules } from "./schedules";
import { registerSettings, validateSettingOptions } from "./settings";
import { readSurface } from "./surface";
import { normalizeTemplateParamIdentities } from "./template-param-identities";
import { registerTextSources } from "./text-sources";
import { registerTranslations } from "./translations";
import { registerUiModel } from "./ui-model";
import { validateViewHeaders } from "./view-headers";
import { registerWebviewValidation } from "./webview-validation";

type NormalizeExtensionSourcesOptions = {
  /** Inspect one install candidate before other project extensions are available. */
  isolatedSource?: boolean;
  /** The project's local folder. Repo-scoped sources inside its `.pstdio/extensions` override other copies. */
  projectFolder?: string;
};

const isRepoLocalSource = (source: LoadedExtensionSource, projectFolder: string | undefined) =>
  projectFolder !== undefined &&
  resolve(source.originalPackagePath ?? source.packagePath).startsWith(
    `${resolve(join(projectFolder, ".pstdio", "extensions"))}${sep}`,
  );

const createOverrideDiagnostic = (source: LoadedExtensionSource, override: LoadedExtensionSource) => ({
  code: "extension_overridden_by_local",
  severity: "warning" as const,
  message: `Extension "${source.manifest.id}" from ${source.sourcePath} is overridden by repo-local ${override.sourcePath}`,
  extensionId: source.manifest.id,
  sourcePath: source.sourcePath,
  metadata: {
    packagePath: source.originalPackagePath ?? source.packagePath,
    override: { sourcePath: override.sourcePath, sourceKind: override.sourceKind },
  },
});

const resolveSources = (
  sources: LoadedExtensionSource[],
  runtime: ExtensionRuntime,
  options: NormalizeExtensionSourcesOptions,
) => {
  const { projectFolder } = options;
  const selected: LoadedExtensionSource[] = [];

  for (const source of sources) {
    const sourceIsLocal = source.sourceKind === "local_path" && isRepoLocalSource(source, projectFolder);
    const duplicates = selected.filter((candidate) => candidate.manifest.id === source.manifest.id);
    const localDuplicate = duplicates.find(
      (candidate) => candidate.sourceKind === "local_path" && isRepoLocalSource(candidate, projectFolder),
    );

    if (!sourceIsLocal && localDuplicate) {
      runtime.diagnostics.push(createOverrideDiagnostic(source, localDuplicate));
      continue;
    }

    if (sourceIsLocal && duplicates.some((candidate) => !isRepoLocalSource(candidate, projectFolder))) {
      for (let index = selected.length - 1; index >= 0; index -= 1) {
        const candidate = selected[index];
        if (candidate?.manifest.id !== source.manifest.id || isRepoLocalSource(candidate, projectFolder)) continue;
        runtime.diagnostics.push(createOverrideDiagnostic(candidate, source));
        selected.splice(index, 1);
      }
    }

    selected.push(source);
  }

  return selected;
};

export const normalizeExtensionSources = (
  sources: LoadedExtensionSource[],
  initialDiagnostics: ExtensionDiagnostic[] = [],
  options: NormalizeExtensionSourcesOptions = {},
): ExtensionRuntime => {
  const runtime = createAccumulator(initialDiagnostics);
  const index = createRegistryIndex();
  const extensionsById = new Map<string, NormalizedExtension>();

  const canonicalSources = sources.map((source) => {
    const id = canonicalExtensionId(source.manifest.id);
    return id === source.manifest.id
      ? source
      : {
          ...source,
          manifest: { ...source.manifest, id, name: canonicalInstallName(source.manifest.id) },
        };
  });
  for (const source of resolveSources(canonicalSources, runtime, options)) {
    const ext = registerExtension(source, runtime, extensionsById);
    if (!validateExtensionDefinition(ext, source, runtime)) continue;

    const presentationSource =
      source.definition.surface === undefined
        ? source
        : {
            ...source,
            definition: { ...source.definition, surface: readSurface(source, runtime) },
          };
    registerCommands(ext, presentationSource, runtime, index);
    registerTextSources(ext, source, runtime, index);
    collectCompositionContributions(ext, presentationSource, runtime);
    registerKeybindings(ext, source, runtime, index);
    registerMiddlewares(ext, source, runtime);
    registerHooks(ext, source, runtime);
    registerSchedules(ext, source, runtime);
    registerSettings(ext, source, runtime);
    registerArtifactMounts(ext, source, runtime, index);
    registerModes(ext, source, runtime);
    registerUiModel(ext, presentationSource, runtime, index);
    registerPages(ext, source, runtime, index);
    registerCommandPaletteResources(ext, source, runtime, index);
    registerContent(ext, source, runtime);
    registerAppearance(ext, source, runtime, index);
    registerTranslations(ext, source, runtime, index);
    registerProviders(ext, source, runtime);
    registerWebviewValidation(ext, source, runtime);
  }

  normalizeTemplateParamIdentities(runtime);
  validateParamOptions(runtime, options.isolatedSource);
  validateSettingOptions(runtime);
  validateCompositionRelationships(runtime);
  validateResourcePrefixes(runtime);
  validatePageDefinitions(runtime);
  validateViewHeaders(runtime);
  validatePageNavigationTargets(runtime);
  normalizeResourcePresentations(runtime);
  normalizeBoardLanes(runtime, options.isolatedSource);

  return runtime;
};
