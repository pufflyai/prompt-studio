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
import type { ProjectState } from "./project-runtime-state";

type ListEnabled = ReturnType<typeof createExtensionService>["listEnabledSourcesForProject"];
type EnabledSource = ProjectExtensionRuntimeSnapshot["enabledSources"][number];

const sameSource = (left: EnabledSource, right: EnabledSource) =>
  right.installedSource.last_error_json?.code !== "extension_identity_conflict" &&
  left.instance.id === right.instance.id &&
  left.installedSource.id === right.installedSource.id &&
  left.installedSource.source_path === right.installedSource.source_path &&
  left.installedSource.source_hash === right.installedSource.source_hash;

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
    if (!original || !enabled?.some((source) => sameSource(original, source)) || revision !== state.enablementRevision)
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
  if (error instanceof ExtensionRuntimeProjectMissingError) throw error;
  const healthy = state.current;
  if (!healthy || state.indexesUntrusted) throw new ExtensionRuntimeLoadFailedError(projectId, error);

  if (state.loadedEnablementRevision !== state.enablementRevision) {
    // Every original handler must still be represented by an enabled source.
    const revision = state.enablementRevision;
    const enabled = await listEnabledSources(projectId).catch(() => undefined);
    const retained =
      enabled && healthy.enabledSources.every((original) => enabled.some((source) => sameSource(original, source)));
    if (!retained || revision !== state.enablementRevision) throw new ExtensionRuntimeLoadFailedError(projectId, error);
  }
  if (state.current !== healthy) throw new ExtensionRuntimeGenerationStaleError(projectId);
  const stale = staleViewFor(state, error);
  const enablement = state.enablementRevision;
  registerRuntimeAdmission(
    stale,
    state.executions,
    () => state.staleView === stale,
    authorizeRuntimeSource(stale, state, enablement, listEnabledSources),
  );
  return stale;
};
