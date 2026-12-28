import { type loadExtensionSources, normalizeExtensionSources } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import type { createExtensionService } from "../../services/extension-service";
import type { createProjectService } from "../../services/project-service";
import type { createWorkspaceService } from "../../services/workspace-service";
import { type ExtensionStorageIndexService, installRuntimeCandidate } from "./extension-storage-indexes";
import {
  ExtensionRuntimeGenerationStaleError,
  ExtensionRuntimeProjectMissingError,
  freezeSnapshot,
  type RuntimeInvalidationInput,
} from "./project-extension-runtime-snapshot";
import {
  canonicalSourcePath,
  createExtensionSourceCache,
  type LoadableExtensionSource,
} from "./project-extension-runtime-sources";
import { createProjectRuntimeActivation } from "./project-runtime-activation";
import { registerRuntimeAdmission } from "./project-runtime-execution";
import { authorizeRuntimeSource, ensureProjectRuntimeReady } from "./project-runtime-fallback";
import {
  prepareProjectRuntime,
  runtimeIndexSignature,
  validateRuntimeReplacement,
} from "./project-runtime-preparation";
import {
  invalidateProjectRuntime,
  markDirty,
  type ProjectState,
  projectRuntimeState,
  readReadyRuntimeSnapshot,
  waitForQuietInvalidations,
} from "./project-runtime-state";

const assertResourcePrefixes = (
  loaded: Awaited<ReturnType<ReturnType<typeof createExtensionSourceCache>["collect"]>>,
) => {
  const runtime = normalizeExtensionSources(loaded.map((record) => record.source));
  const errors = runtime.diagnostics.filter(
    (diagnostic) => diagnostic.code.startsWith("extension_resource_prefix_") && diagnostic.severity === "error",
  );
  if (errors.length)
    throw Object.assign(new Error(errors.map((error) => error.message).join("\n")), { diagnostics: errors });
};

type LoadContext = {
  projectId: string;
  reason: string;
  startedAt: number;
  startRevision: number;
  startContributionRevision: number;
  startEnablementRevision: number;
};

const isStale = (state: ProjectState, context: LoadContext) =>
  state.contributionRevision !== context.startContributionRevision;

// Test seam: reports catalog activity without exposing handlers or settings.
export type ProjectExtensionRuntimeCatalogObserver = {
  onLoadStart?: (event: { projectId: string; reason: string; revision: number }) => void;
  /** Only accepted candidates can publish a generation. */
  onPublish?: (event: { projectId: string; generation: number; loadCount: number }) => void;
  onDiscard?: (event: { projectId: string; code: "extension_runtime_generation_stale" }) => void;
};

export type ProjectExtensionRuntimeCatalog = ReturnType<typeof createProjectExtensionRuntimeCatalog>;

type CandidateExtensionSource = LoadableExtensionSource & {
  extension_id: string;
  preparedRevision?: import("pst-extensions").PreparedExtensionRevision;
};

const logLoadFailure = (context: LoadContext, error: unknown) => {
  apiLogger.error(
    {
      duration_ms: Math.round(performance.now() - context.startedAt),
      err: error,
      event: "extensions.runtime_catalog.load_failed",
      project_id: context.projectId,
      reason: context.reason,
    },
    "Project extension runtime load failed",
  );
};

const logInvalidation = (input: RuntimeInvalidationInput, affected: number) => {
  apiLogger.info(
    {
      affected_projects: affected,
      event: "extensions.runtime_catalog.invalidated",
      project_id: input.projectId,
      reason: input.reason,
      source_path: input.sourcePath,
    },
    "Invalidated project extension runtime snapshots",
  );
};

const catalogWaitMs = (states: Map<string, ProjectState>) => {
  const now = performance.now();
  let oldest = now;
  for (const state of states.values()) {
    oldest = Math.min(oldest, state.loadStartedAt ?? now);
  }
  return Math.floor(now - oldest);
};

export const createProjectExtensionRuntimeCatalog = (deps: {
  extensionService: ReturnType<typeof createExtensionService>;
  projectService: ReturnType<typeof createProjectService>;
  workspaceService: ReturnType<typeof createWorkspaceService>;
  loadSources?: typeof loadExtensionSources;
  extensionStorageService?: ExtensionStorageIndexService;
  observer?: ProjectExtensionRuntimeCatalogObserver;
}) => {
  const sources = createExtensionSourceCache({ loadSources: deps.loadSources });

  const states = new Map<string, ProjectState>();
  const invalidationListeners = new Set<(input: RuntimeInvalidationInput) => void>();
  let generation = 0;

  const stateFor = (projectId: string) => projectRuntimeState(states, projectId);

  const discardStaleLoad = (context: LoadContext) => {
    deps.observer?.onDiscard?.({ projectId: context.projectId, code: "extension_runtime_generation_stale" });
    apiLogger.info(
      {
        code: "extension_runtime_generation_stale",
        duration_ms: Math.round(performance.now() - context.startedAt),
        event: "extensions.runtime_catalog.discarded",
        project_id: context.projectId,
        reason: context.reason,
        revision: context.startRevision,
      },
      "Discarded a project extension runtime load that was invalidated while in flight",
    );
    return new ExtensionRuntimeGenerationStaleError(context.projectId);
  };

  const publishSnapshot = (
    state: ProjectState,
    context: LoadContext,
    loaded: Awaited<ReturnType<typeof prepareProjectRuntime>>,
  ) => {
    generation += 1;
    const snapshot = freezeSnapshot({
      generation,
      project: { id: loaded.project.id, name: loaded.project.name, shorthand: loaded.project.shorthand },
      enabledSources: loaded.enabledSources,
      runtime: loaded.runtime,
      stale: null,
    });
    if (
      !state.current ||
      state.loadedContributionRevision !== context.startContributionRevision ||
      runtimeIndexSignature(state.current.runtime) !== runtimeIndexSignature(snapshot.runtime)
    )
      state.executionRevision += 1;
    const executionRevision = state.executionRevision;
    state.executions.replaceBackends(loaded.retainBackends());
    state.current = snapshot;
    state.staleView = null;
    state.latestLoadError = undefined;
    state.loadedRevision = context.startRevision;
    state.loadedContributionRevision = context.startContributionRevision;
    state.loadedEnablementRevision = context.startEnablementRevision;
    registerRuntimeAdmission(
      snapshot,
      state.executions,
      () =>
        !state.indexesUntrusted &&
        state.executionRevision === executionRevision &&
        state.contributionRevision === context.startContributionRevision,
      authorizeRuntimeSource(
        snapshot,
        state,
        context.startEnablementRevision,
        deps.extensionService.listEnabledSourcesForProject,
      ),
    );
    if (state.revision === context.startRevision) state.dirtyReason = null;
    deps.observer?.onPublish?.({ projectId: context.projectId, generation, loadCount: state.loadCount });
    apiLogger.info(
      {
        duration_ms: Math.round(performance.now() - context.startedAt),
        event: "extensions.runtime_catalog.published",
        generation,
        project_id: context.projectId,
        reason: context.reason,
        source_count: loaded.enabledSources.length,
      },
      "Published project extension runtime snapshot",
    );
    return snapshot;
  };

  const runLoad = async (projectId: string, state: ProjectState) => {
    const reason: string = state.current ? (state.dirtyReason ?? "runtime_refresh") : "cold_read";
    const context: LoadContext = {
      projectId,
      reason,
      startedAt: performance.now(),
      startRevision: state.revision,
      startContributionRevision: state.contributionRevision,
      startEnablementRevision: state.enablementRevision,
    };
    state.loadCount += 1;
    deps.observer?.onLoadStart?.({ projectId, reason, revision: context.startRevision });
    apiLogger.info(
      {
        event: "extensions.runtime_catalog.load_start",
        project_id: projectId,
        reason,
        revision: context.startRevision,
      },
      "Loading project extension runtime snapshot",
    );

    try {
      state.sampledHealth.clear();
      const loaded = await prepareProjectRuntime(deps, sources, projectId, state.sampledHealth, (enabled) => {
        state.knownSourcePaths = new Set(
          enabled.map((source) => canonicalSourcePath(source.installedSource.source_path)),
        );
      });
      if (isStale(state, context)) throw discardStaleLoad(context);
      validateRuntimeReplacement(state.current?.runtime, loaded);
      return await installRuntimeCandidate({
        state,
        storage: deps.extensionStorageService,
        projectId,
        runtime: loaded.runtime,
        validate: () => {
          if (isStale(state, context)) throw discardStaleLoad(context);
        },
        publish: () => publishSnapshot(state, context, loaded),
      });
    } catch (error) {
      if (isStale(state, context) && !(error instanceof ExtensionRuntimeGenerationStaleError))
        throw discardStaleLoad(context);
      if (error instanceof ExtensionRuntimeProjectMissingError) {
        invalidateProjectRuntime(states, projectId, "project_deleted");
      } else if (!(error instanceof ExtensionRuntimeGenerationStaleError)) logLoadFailure(context, error);
      throw error;
    }
  };

  const startLoad = (projectId: string, state: ProjectState) => {
    // A read invalidated during deletion must not retry on the detached state.
    if (states.get(projectId) !== state) return Promise.reject(new ExtensionRuntimeProjectMissingError(projectId));
    state.loadStartedAt = performance.now();
    // Readers that arrive while this load waits for quiet join it, so a burst of invalidations
    // collapses into one load that starts at the newest revision.
    const loading = waitForQuietInvalidations(state)
      .then(() => {
        if (states.get(projectId) !== state) throw new ExtensionRuntimeProjectMissingError(projectId);
        return runLoad(projectId, state);
      })
      .finally(() => {
        if (state.loading === loading) {
          state.loading = null;
          state.loadStartedAt = undefined;
        }
      });
    state.loading = loading;
    return loading;
  };

  const ensureReady = (projectId: string, selection?: "inherit" | "current") =>
    ensureProjectRuntimeReady(
      projectId,
      stateFor(projectId),
      startLoad,
      deps.extensionService.listEnabledSourcesForProject,
      selection,
    );

  // Runs before an enable is persisted, so the candidate is described by its manifest
  // and source path rather than by a row.
  const validateResourcePrefixSet = async (candidates: CandidateExtensionSource[]) => {
    const loaded = (await Promise.all(candidates.map((candidate) => sources.load(candidate)))).filter(
      (record) => record !== null,
    );
    assertResourcePrefixes(loaded);
  };
  const validateResourcePrefixes = async (projectId: string, installedSource: CandidateExtensionSource) => {
    const enabled = (await deps.extensionService.listEnabledSourcesForProject(projectId)).filter(
      (record) => record.installedSource.extension_id !== installedSource.extension_id,
    );
    const loaded = await sources.collect(enabled);
    const candidate = installedSource.preparedRevision
      ? await sources.inspectCandidate(installedSource, installedSource.preparedRevision)
      : await sources.load(installedSource);
    if (candidate) loaded.push(candidate);
    assertResourcePrefixes(loaded);
  };

  // Marks affected projects dirty; the replacement snapshot builds lazily on the
  // next read, so several invalidations coalesce into one load.
  const invalidate = (input: RuntimeInvalidationInput, options?: { flushPendingReload?: boolean }) => {
    let affected = 0;

    if (input.sourcePath) {
      const sourcePath = canonicalSourcePath(input.sourcePath);
      if (input.reason === "source_reloaded") sources.reload(sourcePath);
      else sources.recheck(sourcePath);
      for (const [projectId, state] of states) {
        if (projectId !== input.projectId && !state.knownSourcePaths.has(sourcePath)) continue;
        markDirty(state, input.reason);
        affected += 1;
      }
    } else if (input.projectId) {
      affected = invalidateProjectRuntime(states, input.projectId, input.reason, options);
    } else {
      sources.recheckAll();
      for (const state of states.values()) {
        markDirty(state, input.reason);
        affected += 1;
      }
    }

    logInvalidation(input, affected);
    for (const listener of invalidationListeners) listener(input);
  };

  return {
    get: ensureReady,
    catalogWaitMs: () => catalogWaitMs(states),
    ensureReady,
    loadingHealth: (projectId: string, path: string) => {
      const state = states.get(projectId);
      return state?.loading && state.sampledHealth.has(path) ? [{ message: state.sampledHealth.get(path) }] : [];
    },
    readPublishedSnapshot: (projectId: string) => readReadyRuntimeSnapshot(states.get(projectId)),
    latestLoadError: (projectId: string) => states.get(projectId)?.latestLoadError,
    getSourcesRuntime: sources.loadRuntime,
    getSourceWebview: sources.readWebview,
    ...createProjectRuntimeActivation(ensureReady),
    invalidate,
    validateResourcePrefixes,
    validateResourcePrefixSet,
    subscribeInvalidation: (listener: (input: RuntimeInvalidationInput) => void) => {
      invalidationListeners.add(listener);
      return () => {
        invalidationListeners.delete(listener);
      };
    },
  };
};
