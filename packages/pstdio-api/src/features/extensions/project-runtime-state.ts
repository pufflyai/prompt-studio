import {
  ExtensionRuntimeProjectMissingError,
  type ProjectExtensionRuntimeSnapshot,
  type RuntimeInvalidationReason,
} from "./project-extension-runtime-snapshot";
import { createProjectRuntimeExecutions } from "./project-runtime-execution";
import type { RuntimeRecordAdmission } from "./project-runtime-record-source";

export type ProjectState = {
  /** Bumped on every invalidation; a read waits for a snapshot loaded at its starting revision or later. */
  revision: number;
  /** Bumped by invalidations that can change contributions; a load may publish only if it still matches. */
  contributionRevision: number;
  enablementRevision: number;
  loadedContributionRevision: number;
  executionRevision: number;
  loadedEnablementRevision: number;
  /** Revision the current snapshot was built from; differing from revision means dirty. */
  loadedRevision: number;
  dirtyReason: RuntimeInvalidationReason | null;
  current: ProjectExtensionRuntimeSnapshot | null;
  /** Last healthy snapshot re-published with a stale marker after a whole-load failure. */
  staleView: ProjectExtensionRuntimeSnapshot | null;
  loading: Promise<ProjectExtensionRuntimeSnapshot> | null;
  loadStartedAt?: number;
  /** Source paths from the last read of enabled sources; drives reverse lookup. */
  knownSourcePaths: Set<string>;
  sampledHealth: Map<string, string | undefined>;
  loadCount: number;
  indexesUntrusted: boolean;
  lifetime: AbortController;
  recordModels: RuntimeRecordAdmission;
  executions: ReturnType<typeof createProjectRuntimeExecutions>;
};

const createProjectState = (onDeferredReady: () => void): ProjectState => ({
  revision: 0,
  contributionRevision: 0,
  enablementRevision: 0,
  loadedContributionRevision: -1,
  executionRevision: 0,
  loadedEnablementRevision: -1,
  loadedRevision: -1,
  dirtyReason: null,
  current: null,
  staleView: null,
  loading: null,
  knownSourcePaths: new Set(),
  sampledHealth: new Map(),
  loadCount: 0,
  indexesUntrusted: false,
  lifetime: new AbortController(),
  recordModels: {},
  executions: createProjectRuntimeExecutions(onDeferredReady),
});

export const markDirty = (state: ProjectState, reason: RuntimeInvalidationReason) => {
  state.revision += 1;
  // A webview build only refreshes later reads: the load in flight still serves the reads that
  // started before the build, and the next read loads again and rechecks the source.
  if (reason !== "webviews_built") state.contributionRevision += 1;
  if (
    reason === "project_deleted" ||
    reason === "enablement_changed" ||
    reason === "source_changed" ||
    reason === "source_reloaded"
  )
    state.enablementRevision += 1;
  state.staleView = null;
  state.dirtyReason = reason;
};

export const invalidateProjectRuntime = (
  states: Map<string, ProjectState>,
  projectId: string,
  reason: RuntimeInvalidationReason,
) => {
  const state = states.get(projectId);
  if (!state) return 0;
  markDirty(state, reason);
  if (reason === "project_deleted") {
    // Drop the publication immediately. Admitted calls own their remaining leases.
    state.lifetime.abort(new ExtensionRuntimeProjectMissingError(projectId));
    state.current = null;
    state.executions.replaceBackends();
    states.delete(projectId);
  }
  return 1;
};

export const projectRuntimeState = (
  states: Map<string, ProjectState>,
  projectId: string,
  onDeferredReady: () => void,
) => {
  const existing = states.get(projectId);
  if (existing) return existing;
  const created = createProjectState(() => {
    if (states.get(projectId) === created && !readReadyRuntimeSnapshot(created)) onDeferredReady();
  });
  states.set(projectId, created);
  return created;
};

export const readReadyRuntimeSnapshot = (state: ProjectState | undefined) =>
  state && !state.lifetime.signal.aborted && !state.indexesUntrusted && state.loadedRevision === state.revision
    ? state.current
    : null;
