import type {
  ExtensionDiagnostic,
  ExtensionRuntime,
  RuntimeArtifactMount,
  RuntimeCliContribution,
  RuntimeCommandPaletteResourceRecord,
  RuntimeCommandRecord,
  RuntimeFileIconThemeRecord,
  RuntimeKeybindingRecord,
  RuntimePrivateHandlerRecord,
  RuntimeThemeRecord,
  RuntimeTranslationRecord,
  RuntimeViewRecord,
} from "../../types/runtime";

export type Accumulator = ExtensionRuntime;

export type RegistryIndex = {
  commandIds: Map<string, RuntimeCommandRecord>;
  privateHandlerIds: Map<string, RuntimePrivateHandlerRecord>;
  cliKeys: Map<string, RuntimeCliContribution>;
  mountKeys: Map<string, RuntimeArtifactMount>;
  commandPaletteResourceIds: Map<string, RuntimeCommandPaletteResourceRecord>;
  themeIds: Map<string, RuntimeThemeRecord>;
  fileIconThemeIds: Map<string, RuntimeFileIconThemeRecord>;
  translationIds: Map<string, RuntimeTranslationRecord>;
  keybindingDedupe: Map<string, RuntimeKeybindingRecord>;
  extensionIds: Set<string>;
  viewIds: Map<string, RuntimeViewRecord>;
  /** Modes with a placement that moved from Main to Side. */
  sideModeIds: Set<string>;
};

export const createAccumulator = (initialDiagnostics: ExtensionDiagnostic[]): Accumulator => ({
  extensions: [],
  commands: [],
  actionBindings: {},
  connections: [],
  privateHandlers: [],
  middlewares: [],
  hooks: [],
  cli: [],
  schedules: [],
  artifactMounts: [],
  modes: [],
  views: [],
  viewMenus: [],
  placements: [],
  navigationItems: [],
  navigationTrees: [],
  pages: [],
  statusBarItems: [],
  resourceKinds: [],
  resourceHierarchyProviders: [],
  activityItems: [],
  settingsSections: [],
  settingsPanels: [],
  commandPaletteResources: [],
  keybindings: [],
  settings: [],
  templateTypes: [],
  templates: [],
  skills: [],
  themes: [],
  fileIconThemes: [],
  translations: [],
  harnesses: [],
  workspaceTypes: [],
  diagnostics: [...initialDiagnostics],
});

export const createRegistryIndex = (): RegistryIndex => ({
  commandIds: new Map(),
  privateHandlerIds: new Map(),
  cliKeys: new Map(),
  mountKeys: new Map(),
  commandPaletteResourceIds: new Map(),
  themeIds: new Map(),
  fileIconThemeIds: new Map(),
  translationIds: new Map(),
  keybindingDedupe: new Map(),
  extensionIds: new Set(),
  viewIds: new Map(),
  sideModeIds: new Set(),
});

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
