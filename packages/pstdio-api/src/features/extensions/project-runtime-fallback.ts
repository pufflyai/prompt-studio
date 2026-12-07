import type { createExtensionService } from "../../services/extension-service";
import {
  ExtensionRuntimeGenerationStaleError,
  ExtensionRuntimeLoadFailedError,
  ExtensionRuntimeProjectMissingError,
  freezeSnapshot,
  type ProjectExtensionRuntimeSnapshot,
} from "./project-extension-runtime-snapshot";
import { registerRuntimeAdmission, runtimeExecutionIsAuthorized } from "./project-runtime-execution";
import type { ProjectState } from "./project-runtime-state";

const staleViewFor = (state: ProjectState, error: unknown) => {
  state.staleView ??= freezeSnapshot({
    ...(state.current as ProjectExtensionRuntimeSnapshot),
    stale: {
      code: "extension_runtime_load_failed",
      message: error instanceof Error ? error.message : String(error),
    },
  });
  return state.staleView;
};

export const resolveRuntimeReadFailure = async (
  projectId: string,
  state: ProjectState,
  error: unknown,
  listEnabledSources: ReturnType<typeof createExtensionService>["listEnabledSourcesForProject"],
) => {
  if (error instanceof ExtensionRuntimeProjectMissingError) throw error;
  const healthy = state.current;
  if (!healthy) throw new ExtensionRuntimeLoadFailedError(projectId, error);

  if (state.loadedEnablementRevision !== state.enablementRevision) {
    // A stale generation can execute only while every represented source remains enabled.
    const revision = state.enablementRevision;
    const enabled = await listEnabledSources(projectId).catch(() => undefined);
    const retained =
      enabled &&
      healthy.enabledSources.every(({ instance, installedSource }) =>
        enabled.some(
          (source) => source.instance.id === instance.id && source.installedSource.id === installedSource.id,
        ),
      );
    if (!retained || revision !== state.enablementRevision) throw new ExtensionRuntimeLoadFailedError(projectId, error);
  }

  if (state.current !== healthy) throw new ExtensionRuntimeGenerationStaleError(projectId);
  const stale = staleViewFor(state, error);
  const enablement = state.enablementRevision;
  registerRuntimeAdmission(
    stale,
    state.executions,
    () => state.staleView === stale,
    () => state.enablementRevision === enablement,
  );
  return stale;
};

export const readInheritedRuntime = (projectId: string, state: ProjectState) => {
  const inherited = state.executions.inheritedSnapshot(projectId);
  if (inherited) {
    if (runtimeExecutionIsAuthorized(inherited)) return inherited;
    throw new ExtensionRuntimeGenerationStaleError(projectId);
  }
};
