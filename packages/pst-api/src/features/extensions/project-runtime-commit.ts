import type { createExtensionService } from "../../services/extension-service";
import type { ProjectExtensionRuntimeCatalogObserver } from "./project-extension-runtime-catalog";
import { freezeSnapshot } from "./project-extension-runtime-snapshot";
import { registerRuntimeAdmission } from "./project-runtime-execution";
import { authorizeRuntimeSource } from "./project-runtime-fallback";
import { type prepareProjectRuntime, runtimeIndexSignature } from "./project-runtime-preparation";
import { notifyRuntimePublished } from "./project-runtime-publication";
import type { ProjectState } from "./project-runtime-state";

export type LoadContext = {
  projectId: string;
  reason: string;
  startedAt: number;
  startRevision: number;
  startContributionRevision: number;
  startEnablementRevision: number;
};

const candidateSnapshot = (generation: number, loaded: Awaited<ReturnType<typeof prepareProjectRuntime>>) =>
  freezeSnapshot({
    generation,
    project: { id: loaded.project.id, name: loaded.project.name, shorthand: loaded.project.shorthand },
    enabledSources: loaded.enabledSources,
    runtime: loaded.runtime,
    recordStorage: loaded.recordStorage,
    stale: null,
  });

export const prepareRuntimePublication = (input: {
  state: ProjectState;
  context: LoadContext;
  loaded: Awaited<ReturnType<typeof prepareProjectRuntime>>;
  counter: { generation: number };
  lifetime: AbortSignal;
  listEnabled: ReturnType<typeof createExtensionService>["listEnabledSourcesForProject"];
  observer?: ProjectExtensionRuntimeCatalogObserver;
}) => {
  const { state, context, loaded } = input;
  const nextGeneration = input.counter.generation + 1;
  const snapshot = candidateSnapshot(nextGeneration, loaded);
  const changed =
    !state.current ||
    state.loadedContributionRevision !== context.startContributionRevision ||
    runtimeIndexSignature(state.current.runtime) !== runtimeIndexSignature(snapshot.runtime);
  const executionRevision = state.executionRevision + Number(changed);
  const previous = {
    current: state.current,
    staleView: state.staleView,
    latestLoadError: state.latestLoadError,
    loadedRevision: state.loadedRevision,
    loadedContributionRevision: state.loadedContributionRevision,
    loadedEnablementRevision: state.loadedEnablementRevision,
    executionRevision: state.executionRevision,
    dirtyReason: state.dirtyReason,
  };
  registerRuntimeAdmission(
    snapshot,
    state.executions,
    () =>
      !input.lifetime.aborted &&
      !state.indexesUntrusted &&
      state.executionRevision === executionRevision &&
      state.contributionRevision === context.startContributionRevision,
    authorizeRuntimeSource(snapshot, state, context.startEnablementRevision, input.listEnabled),
  );
  return {
    snapshot,
    commit() {
      state.current = snapshot;
      state.staleView = null;
      state.latestLoadError = undefined;
      state.loadedRevision = context.startRevision;
      state.loadedContributionRevision = context.startContributionRevision;
      state.loadedEnablementRevision = context.startEnablementRevision;
      state.executionRevision = executionRevision;
      if (state.revision === context.startRevision) state.dirtyReason = null;
      state.indexesUntrusted = false;
      input.counter.generation = nextGeneration;
    },
    restore() {
      state.current = previous.current;
      state.staleView = previous.staleView;
      state.latestLoadError = previous.latestLoadError;
      state.loadedRevision = previous.loadedRevision;
      state.loadedContributionRevision = previous.loadedContributionRevision;
      state.loadedEnablementRevision = previous.loadedEnablementRevision;
      state.executionRevision = previous.executionRevision;
      state.dirtyReason = previous.dirtyReason;
    },
    notify: () => {
      state.executions.replaceBackends(loaded.retainBackends());
      notifyRuntimePublished({
        observer: input.observer,
        projectId: context.projectId,
        generation: nextGeneration,
        loadCount: state.loadCount,
        startedAt: context.startedAt,
        reason: context.reason,
        sourceCount: loaded.enabledSources.length,
      });
    },
  };
};
