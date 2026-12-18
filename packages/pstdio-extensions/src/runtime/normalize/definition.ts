import type { ContributionKind } from "@pstdio/sdk/extensions";
import type { NormalizedExtension } from "../../types/runtime";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator } from "./accumulator";
import { normalizeStorageDeclaration } from "./storage";

const contributionKeys = new Set(
  Object.keys({
    activityItems: true,
    artifactMounts: true,
    commandPaletteResources: true,
    commands: true,
    connections: true,
    defaultLocale: true,
    fileIconThemes: true,
    harnesses: true,
    hooks: true,
    keybindings: true,
    middlewares: true,
    modes: true,
    navigationItems: true,
    navigationTrees: true,
    pages: true,
    placements: true,
    projectSetup: true,
    resourceKinds: true,
    boardLanes: true,
    resourcePresentations: true,
    resourceHierarchyProviders: true,
    schedules: true,
    settings: true,
    settingsPanels: true,
    settingsSections: true,
    statusBarItems: true,
    storageIndexes: true,
    storage: true,
    skills: true,
    templateTypes: true,
    templates: true,
    themes: true,
    textSources: true,
    translations: true,
    views: true,
    viewMenus: true,
    workspaceTypes: true,
  }),
);

const collectionKinds = new Map<string, ContributionKind>([
  ["activityItems", "activity-item"],
  ["artifactMounts", "artifact-mount"],
  ["commandPaletteResources", "command-palette-resource"],
  ["commands", "command"],
  ["connections", "connection"],
  ["fileIconThemes", "file-icon-theme"],
  ["harnesses", "harness"],
  ["hooks", "hook"],
  ["keybindings", "keybinding"],
  ["middlewares", "middleware"],
  ["modes", "mode"],
  ["navigationItems", "navigation-item"],
  ["navigationTrees", "navigation-tree"],
  ["pages", "page"],
  ["placements", "placement"],
  ["resourceHierarchyProviders", "resource-hierarchy-provider"],
  ["resourceKinds", "resource-kind"],
  ["schedules", "schedule"],
  ["settingsPanels", "settings-panel"],
  ["settingsSections", "settings-section"],
  ["skills", "skill"],
  ["statusBarItems", "status-bar-item"],
  ["templates", "template"],
  ["templateTypes", "template-type"],
  ["themes", "theme"],
  ["textSources", "text-source"],
  ["viewMenus", "view-menu"],
  ["views", "view"],
  ["workspaceTypes", "workspace-type"],
]);

const aliasesByCollection = new Map<string, readonly string[]>([
  ["hooks", ["eventId", "handler"]],
  ["keybindings", ["args"]],
  ["middlewares", ["commandId", "handler"]],
  ["modes", ["defaultResource", "modePanels", "panelRegions", "resources"]],
  ["schedules", ["commandId", "cron", "repoId", "repoPath"]],
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const invalidCollectionDiagnostic = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  key: string,
  message: string,
) =>
  createDiagnostic({
    code: "invalid_contribution_collection",
    message,
    extensionId: ext.id,
    sourcePath: source.sourcePath,
    metadata: { key },
  });

const validateContributionRecord = (input: {
  contribution: unknown;
  ext: NormalizedExtension;
  index: number;
  key: string;
  kind: ContributionKind;
  runtime: Accumulator;
  source: LoadedExtensionSource;
}) => {
  const { contribution, ext, index, key, kind, runtime, source } = input;
  if (!isRecord(contribution) || typeof contribution.id !== "string" || contribution.id.trim().length === 0) {
    runtime.diagnostics.push(
      invalidCollectionDiagnostic(
        ext,
        source,
        key,
        `Extension "${ext.id}" ${kind} contribution at index ${index} must define a non-empty local id`,
      ),
    );
    return false;
  }

  let valid = true;
  if (
    !isRecord(contribution.ref) ||
    contribution.ref.kind !== kind ||
    contribution.ref.id !== contribution.id ||
    contribution.ref.extensionId !== undefined
  ) {
    valid = false;
    runtime.diagnostics.push(
      invalidCollectionDiagnostic(
        ext,
        source,
        key,
        `Extension "${ext.id}" ${kind} "${contribution.id}" must contain its local typed ref`,
      ),
    );
  }

  for (const alias of aliasesByCollection.get(key) ?? []) {
    if (!Object.hasOwn(contribution, alias)) continue;
    valid = false;
    runtime.diagnostics.push(
      createDiagnostic({
        code: "removed_extension_contribution_field",
        message: `Extension "${ext.id}" ${kind} "${contribution.id}" uses removed field "${alias}"`,
        extensionId: ext.id,
        sourcePath: source.sourcePath,
        metadata: { key, kind, localId: contribution.id, field: alias },
      }),
    );
  }
  return valid;
};

const validateContributionCollections = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
) => {
  let valid = true;
  const definition = source.definition as unknown as Record<string, unknown>;
  for (const [key, kind] of collectionKinds) {
    const raw = definition[key];
    if (raw === undefined) continue;
    if (!Array.isArray(raw)) {
      valid = false;
      runtime.diagnostics.push(
        invalidCollectionDiagnostic(ext, source, key, `Extension "${ext.id}" contribution "${key}" must be an array`),
      );
      continue;
    }
    for (const [index, contribution] of raw.entries()) {
      if (!validateContributionRecord({ contribution, ext, index, key, kind, runtime, source })) valid = false;
    }
  }
  return valid;
};

export const validateExtensionDefinition = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
) => {
  try {
    // Source identity also identifies unchanged schedules across catalog refreshes.
    // Validate without replacing the loader-owned definition; storage opens apply defaults.
    normalizeStorageDeclaration(source.definition.storage);
  } catch (error) {
    runtime.diagnostics.push(
      invalidCollectionDiagnostic(
        ext,
        source,
        "storage",
        error instanceof Error ? error.message : "Invalid storage declaration",
      ),
    );
    return false;
  }
  for (const key of Object.keys(source.definition).sort()) {
    if (contributionKeys.has(key)) continue;
    runtime.diagnostics.push(
      createDiagnostic({
        code: "unknown_extension_contribution",
        message: `Extension "${ext.id}" declares unknown contribution "${key}"`,
        extensionId: ext.id,
        sourcePath: source.sourcePath,
        metadata: { key },
      }),
    );
  }
  const setup = source.definition.projectSetup;
  const status = setup?.statusCommand;
  if (
    status &&
    (status.kind !== "command" ||
      (status.extensionId && status.extensionId !== ext.id) ||
      !source.definition.commands?.some(
        (command) =>
          command.id === status.id &&
          command.readOnly &&
          !command.mutating &&
          !command.stream &&
          !command.confirmation &&
          !command.requiresOwnerConfirmation &&
          !command.copyResultToClipboard &&
          !command.resourceMutation &&
          !Object.keys(command.params ?? {}).length,
      ))
  ) {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_project_setup",
        message: "Project setup statusCommand must reference an owned read-only command without parameters",
        extensionId: ext.id,
        sourcePath: source.sourcePath,
      }),
    );
    return false;
  }
  if (setup?.hiddenSetting && source.definition.settings?.properties[setup.hiddenSetting]?.type !== "boolean") {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_project_setup",
        message: "Project setup hiddenSetting must reference a declared boolean setting",
        extensionId: ext.id,
        sourcePath: source.sourcePath,
      }),
    );
    return false;
  }
  if (
    setup &&
    (!setup.view ||
      setup.view.kind !== "view" ||
      (setup.view.extensionId && setup.view.extensionId !== ext.id) ||
      !source.definition.views?.some((view) => view.id === setup.view.id))
  ) {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_project_setup",
        message: "Project setup must reference this extension's declared view",
        extensionId: ext.id,
        sourcePath: source.sourcePath,
      }),
    );
    return false;
  }
  return validateContributionCollections(ext, source, runtime);
};
