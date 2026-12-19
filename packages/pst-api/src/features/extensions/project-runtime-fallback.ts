import type { createExtensionService } from "../../services/extension-service";
import {
  ExtensionRuntimeGenerationStaleError,
  ExtensionRuntimeLoadFailedError,
  ExtensionRuntimeProjectMissingError,
  freezeSnapshot,
  type ProjectExtensionRuntimeSnapshot,
  resolveEnabledSourceForRecord,
} from "./project-extension-runtime-snapshot";
import { type RuntimeAuthorization, registerRuntimeAdmission } from "./project-runtime-execution";
import { type ProjectState, readReadyRuntimeSnapshot } from "./project-runtime-state";

type ListEnabled = ReturnType<typeof createExtensionService>["listEnabledSourcesForProject"];
type EnabledSource = ProjectExtensionRuntimeSnapshot["enabledSources"][number];

const sameEnabledOwner = (left: EnabledSource, right: EnabledSource) =>
  right.installedSource.last_error_json?.code !== "extension_identity_conflict" &&
  left.instance.id === right.instance.id &&
  left.installedSource.id === right.installedSource.id &&
  left.installedSource.extension_id === right.installedSource.extension_id &&
  left.installedSource.source_path === right.installedSource.source_path;

const sameSource = (left: EnabledSource, right: EnabledSource) =>
  sameEnabledOwner(left, right) && left.installedSource.source_hash === right.installedSource.source_hash;

export const authorizeRuntimeSource =
  (
    snapshot: ProjectExtensionRuntimeSnapshot,
    state: ProjectState,
    enablement: number,
    listEnabled: ListEnabled,
  ): RuntimeAuthorization =>
  async (extensionId, invoke) => {
    if (state.enablementRevision === enablement) return invoke();
    const revision = state.enablementRevision;
    const record = snapshot.runtime.extensions.find(({ id }) => id === extensionId);
    const original =
      record && resolveEnabledSourceForRecord(record.sourcePath, snapshot.enabledSources, snapshot.runtime.extensions);
    const enabled = original && (await listEnabled(snapshot.project.id).catch(() => undefined));
    const matches = snapshot.stale ? sameEnabledOwner : sameSource;
    if (!original || !enabled?.some((source) => matches(original, source)) || revision !== state.enablementRevision)
      throw new ExtensionRuntimeGenerationStaleError(snapshot.project.id);
    return invoke();
  };

const staleViewFor = (state: ProjectState, error: unknown) => {
  state.staleView ??= freezeSnapshot({
    ...(state.current as ProjectExtensionRuntimeSnapshot),
    stale: {
      code: "extension_runtime_load_failed",
      message: error instanceof Error ? error.message : String(error),
      extensionId:
        error instanceof Error && "extensionId" in error && typeof error.extensionId === "string"
          ? error.extensionId
          : undefined,
    },
  });
  return state.staleView;
};

export const resolveRuntimeReadFailure = async (
  projectId: string,
  state: ProjectState,
  error: unknown,
  listEnabledSources: ListEnabled,
) => {
  state.lifetime.signal.throwIfAborted();
  if (error instanceof ExtensionRuntimeProjectMissingError) throw error;
  const healthy = state.current;
  if (!healthy || state.indexesUntrusted) throw new ExtensionRuntimeLoadFailedError(projectId, error);

  if (state.loadedEnablementRevision !== state.enablementRevision) {
    // A changed hash can describe an unaccepted upgrade of this same owner. The
    // retained handler still uses its accepted generation, with its own process permissions.
    const revision = state.revision;
    const enabled = await listEnabledSources(projectId).catch(() => undefined);
    state.lifetime.signal.throwIfAborted();
    if (state.current !== healthy || revision !== state.revision)
      throw new ExtensionRuntimeGenerationStaleError(projectId);
    const retained =
      enabled &&
      healthy.enabledSources.every((original) => enabled.some((source) => sameEnabledOwner(original, source)));
    if (!retained || state.indexesUntrusted) throw new ExtensionRuntimeLoadFailedError(projectId, error);
  }
  if (state.current !== healthy) throw new ExtensionRuntimeGenerationStaleError(projectId);
  const stale = staleViewFor(state, error);
  const enablement = state.enablementRevision;
  registerRuntimeAdmission(
    stale,
    state.executions,
    () => !state.lifetime.signal.aborted && state.staleView === stale,
    authorizeRuntimeSource(stale, state, enablement, listEnabledSources),
  );
  return stale;
};

const recoverRuntimeRead = async (
  projectId: string,
  state: ProjectState,
  error: unknown,
  listEnabledSources: ListEnabled,
) => {
  if (error instanceof ExtensionRuntimeGenerationStaleError) return null;
  try {
    return await resolveRuntimeReadFailure(projectId, state, error, listEnabledSources);
  } catch (recoveryError) {
    if (recoveryError instanceof ExtensionRuntimeGenerationStaleError) return null;
    throw recoveryError;
  }
};

export const ensureProjectRuntimeReady = async (
  projectId: string,
  state: ProjectState,
  startLoad: (projectId: string, state: ProjectState) => Promise<ProjectExtensionRuntimeSnapshot>,
  listEnabledSources: ListEnabled,
): Promise<ProjectExtensionRuntimeSnapshot> => {
  state.lifetime.signal.throwIfAborted();
  const held = state.executions.inheritedSnapshot(projectId);
  if (held) return held;
  const published = readReadyRuntimeSnapshot(state);
  if (published) return published;
  // Only reuse a fallback that already passed the enablement checks. Invalidation clears it.
  if (state.staleView && state.executions.deferredSince() !== undefined) return state.staleView;
  // View asset changes after this call started only need to refresh later reads.
  let requested = state.revision;
  for (;;) {
    state.lifetime.signal.throwIfAborted();
    if (state.current && !state.indexesUntrusted && state.loadedRevision >= requested) return state.current;
    try {
      await (state.loading ?? startLoad(projectId, state));
    } catch (error) {
      state.lifetime.signal.throwIfAborted();
      const stale = await recoverRuntimeRead(projectId, state, error, listEnabledSources);
      if (stale) return stale;
      requested = state.revision;
    }
  }
};
