export {
  type CheckExtensionsInput,
  type CheckExtensionsResult,
  checkExtensions,
  formatCheckReport,
} from "./check";
export { buildCliHelpTree, type CliHelpNode } from "./cli-help";
export { toCommandPaletteContributions } from "./command-palette-contributions";
export { createDiagnostic } from "./diagnostics";
export {
  discoverExtensionPackages,
  discoverExtensionPackagesInUserRoot,
  pstdioExtensionsRoot,
  pstdioHomeRoot,
} from "./discovery";
export {
  checkExtensionHostCompatibility,
  dashboardExtensionHostCapabilities,
} from "./host-capabilities";
export {
  type ExtensionPackageRef,
  extensionLoadKey,
  type LoadExtensionSourcesOptions,
  type LoadedExtensionSource,
  loadExtensionPackage,
  loadExtensionSources,
  readExtensionLoadCount,
} from "./loader";
export { normalizeExtensionSources } from "./normalize";
export { keybindingDedupeEntries } from "./normalize/keybindings";
export {
  findFirstReservedKeybindingConflict,
  findReservedKeybindingConflict,
  findReservedKeybindingConflicts,
  listReservedKeybindings,
  type ReservedKeybindingMatch,
  type ReservedKeybindingPlatform,
  type ReservedKeybindingReason,
} from "./normalize/reserved-keybindings";
export { toSettingDefinitionRecord } from "./normalize/settings";
export {
  type ExtensionLoadScope,
  getExtensionApiVersionError,
  isRuntimeCliName,
  type PackageManifest,
  type ReadPackageManifestResult,
  readPackageManifest,
  readPackageManifestMetadata,
} from "./package-manifest";
export {
  configureExtensionPreparationWorker,
  createPreparationClient,
  createPreparationScope,
  isPreparationHost,
  type PreparationOptions,
  retainExtensionPreparation,
  runExtensionPreparation,
  stopExtensionPreparation,
  stopUnownedExtensionPreparation,
  subscribePreparationEvents,
  withBackgroundPreparation,
  withRequestedPreparation,
} from "./preparation-client";
export {
  acceptPreparedRevision,
  inspectExtensionLoadKey,
  type PreparedExtensionRevision,
  preparedRevisionState,
  prepareExtensionRevision,
  readAcceptedRevision,
} from "./prepared-revision";
export {
  createExtensionInstallEnvironment,
  createExtensionProcessEnvironment,
  ProcessEnvironmentUnavailableError,
} from "./process-environment";
export { parseProcessEnvironmentDeclaration } from "./process-environment-declaration";
export {
  createProcessHandleProxy,
  createProcessOwner,
  failedProcessHandle,
  type ProcessOwner,
  processError,
} from "./process-owner";
export {
  type BuildEnvironmentInput,
  type CommandExecuteInput,
  type CommandRunner,
  type CommandRunnerEnvironment,
  type CommandRunnerHostDeps,
  createCommandRunner,
  createInvocationScope,
  DEFAULT_MAX_COMMAND_DEPTH,
  type HostCommandExecuteInput,
  type HostCommandRunnerEnvironment,
  type InvocationScope,
  type RecordsCommandRunnerEnvironment,
  type RecordsScopedHostApis,
  resolveDeclaredParams,
  type ScopeDisposer,
  type ScopedHostApis,
  validateCommandParams,
} from "./runner";
export { type LoadExtensionRuntimeInput, loadExtensionRuntime } from "./runtime";
