import type { ExtensionApiMode } from "pst-api-contracts/extension-host";
import { type loadExtensionSources, normalizeExtensionSources } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import type { createExtensionService } from "../../services/extension-service";
import type { createProjectService } from "../../services/project-service";
import type { createWorkspaceService } from "../../services/workspace-service";
import { createContributionDiagnostics } from "./contribution-diagnostics";
import { type ExtensionStorageIndexService, installRuntimeCandidate } from "./extension-storage-indexes";
import {
  ExtensionRuntimeGenerationStaleError,
  ExtensionRuntimeProjectMissingError,
  type ProjectExtensionRuntimeSnapshot,
  type RuntimeInvalidationInput,
} from "./project-extension-runtime-snapshot";
import {
  canonicalSourcePath,
  createExtensionSourceCache,
  type LoadableExtensionSource,
} from "./project-extension-runtime-sources";
import { createProjectRuntimeActivation } from "./project-runtime-activation";
import { type LoadContext, prepareRuntimePublication } from "./project-runtime-commit";
import { ensureProjectRuntimeReady } from "./project-runtime-fallback";
import { invalidateRuntimeSources } from "./project-runtime-invalidation";
import { createRuntimeCatalogLifecycle } from "./project-runtime-lifecycle";
import { prepareProjectRuntime, validateRuntimeReplacement } from "./project-runtime-preparation";
import { installRecordRuntimeCandidate } from "./project-runtime-record-installation";
import {
  createRuntimeRecordSources,
  type RuntimeRecordOwner,
  type RuntimeRecordService,
  unavailableRuntimeRecordDeclarations,
} from "./project-runtime-record-source";
import {
  flushPendingReload,
  invalidateProjectRuntime,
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

const catalogWaitMs = (states: Map<string, ProjectState>) => {
  const now = performance.now();
  let oldest = now;
  for (const state of states.values()) {
    oldest = Math.min(oldest, state.loadStartedAt ?? now);
  }
  return Math.floor(now - oldest);
};
const contributionSnapshot = (state: ProjectState | undefined) => {
  const snapshot = readReadyRuntimeSnapshot(state);
  return snapshot
    ? {
        generation: snapshot.generation,
        sources: snapshot.runtime.extensions.map(({ id, sourcePath }) => ({ id, sourcePath })),
      }
    : null;
};

type EnsureReady = (projectId: string, selection?: "inherit" | "current") => Promise<ProjectExtensionRuntimeSnapshot>;

export const createProjectExtensionRuntimeCatalog = (deps: {
  extensionApiMode?: ExtensionApiMode;
  extensionService: Pick<ReturnType<typeof createExtensionService>, "listEnabledSourcesForProject">;
  projectService: Pick<ReturnType<typeof createProjectService>, "get">;
  workspaceService: Pick<ReturnType<typeof createWorkspaceService>, "getDefault" | "list">;
  loadSources?: typeof loadExtensionSources;
  extensionStorageService?: ExtensionStorageIndexService;
  recordStorageService?: RuntimeRecordService;
  resolveRecordOwner?(projectId: string, extensionId: string): RuntimeRecordOwner | null;
  observer?: ProjectExtensionRuntimeCatalogObserver;
}) => {
  const sources = createExtensionSourceCache({
    loadSources: deps.loadSources,
    extensionApiMode: deps.extensionApiMode,
  });

  const states = new Map<string, ProjectState>();
  const contributionDiagnostics = createContributionDiagnostics({
    readSnapshot: (projectId) => contributionSnapshot(states.get(projectId)),
  });
  const invalidationListeners = new Set<(input: RuntimeInvalidationInput) => void>();
  const counter = { generation: 0 };
  const lifetime = new AbortController();

  const stateFor = (projectId: string) => {
    if (lifetime.signal.aborted) throw new Error("Project runtime catalog is closed");
    return projectRuntimeState(states, projectId);
  };
  const recordSources: ReturnType<typeof createRuntimeRecordSources> | undefined = deps.recordStorageService
    ? createRuntimeRecordSources({
        records: deps.recordStorageService,
        resolveOwner: (projectId, extensionId) => {
          if (!deps.resolveRecordOwner) throw new Error("Record runtime owner resolution is unavailable");
          return deps.resolveRecordOwner(projectId, extensionId);
        },
        state: (projectId) => states.get(projectId),
        ready: (projectId) => ensureReady(projectId),
      })
    : undefined;

  const lifecycle = createRuntimeCatalogLifecycle({
    states,
    lifetime,
    closeSubscriptions: () => {
      recordSources?.close();
      invalidationListeners.clear();
    },
  });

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
      const preparePublication = () =>
        prepareRuntimePublication({
          state,
          context,
          loaded,
          counter,
          lifetime: lifetime.signal,
          listEnabled: deps.extensionService.listEnabledSourcesForProject,
          observer: deps.observer,
        });
      const validate = () => {
        state.lifetime.signal.throwIfAborted();
        if (isStale(state, context)) throw discardStaleLoad(context);
      };
      if (recordSources && deps.recordStorageService)
        return await installRecordRuntimeCandidate({
          state,
          records: deps.recordStorageService,
          sources: recordSources,
          source: {
            project: { id: loaded.project.id, name: loaded.project.name, shorthand: loaded.project.shorthand },
            enabledSources: loaded.enabledSources,
            recordStorage: loaded.recordStorage,
          },
          validate,
          preparePublication,
        });
      return await installRuntimeCandidate({
        state,
        storage: deps.extensionStorageService,
        projectId,
        runtime: loaded.runtime,
        validate,
        publish: () => {
          const publication = preparePublication();
          publication.commit();
          publication.notify();
          return publication.snapshot;
        },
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

  const ensureReady: EnsureReady = lifecycle.own((projectId, selection) =>
    ensureProjectRuntimeReady(
      projectId,
      stateFor(projectId),
      startLoad,
      deps.extensionService.listEnabledSourcesForProject,
      selection,
    ),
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
    if (lifetime.signal.aborted) return;
    contributionDiagnostics.clear(input.projectId);
    const affected = invalidateRuntimeSources(states, sources, input);
    if (options?.flushPendingReload && input.projectId) flushPendingReload(states.get(input.projectId));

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
    recordSources?.changed(input);
    for (const listener of invalidationListeners) listener(input);
  };

  return {
    get: ensureReady,
    recordModelDeclarations: recordSources?.declarations ?? unavailableRuntimeRecordDeclarations,
    close: lifecycle.close,
    reportContributionDiagnostics: contributionDiagnostics.report,
    readContributionDiagnostics: contributionDiagnostics.read,
    catalogWaitMs: () => catalogWaitMs(states),
    ensureReady,
    loadingHealth: (projectId: string, path: string) => {
      const state = states.get(projectId);
      return state?.loading && state.sampledHealth.has(path) ? [{ message: state.sampledHealth.get(path) }] : [];
    },
    readPublishedSnapshot: (projectId: string) => readReadyRuntimeSnapshot(states.get(projectId)),
    latestLoadError: (projectId: string) => states.get(projectId)?.latestLoadError,
    getSourcesRuntime: lifecycle.own(sources.loadRuntime),
    getSourceWebview: lifecycle.own(sources.readWebview),
    ...createProjectRuntimeActivation(ensureReady),
    invalidate,
    validateResourcePrefixes: lifecycle.own(validateResourcePrefixes),
    validateResourcePrefixSet: lifecycle.own(validateResourcePrefixSet),
    subscribeInvalidation: (listener: (input: RuntimeInvalidationInput) => void) => {
      lifetime.signal.throwIfAborted();
      invalidationListeners.add(listener);
      return () => {
        invalidationListeners.delete(listener);
      };
    },
  };
};
