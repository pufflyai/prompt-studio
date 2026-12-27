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
  /** When the latest invalidation arrived; a reload during a burst waits for this to go quiet. */
  invalidatedAt: number;
  /** An invalidation arrived while a load was pending, so the next load waits for quiet. */
  invalidatedDuringLoad: boolean;
  wakeReload?: () => void;
  current: ProjectExtensionRuntimeSnapshot | null;
  /** Last healthy snapshot re-published with a stale marker after a whole-load failure. */
  staleView: ProjectExtensionRuntimeSnapshot | null;
  /** The newest whole-load failure since the last publish. The stale view keeps its first failure for admission. */
  latestLoadError?: unknown;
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

const createProjectState = (): ProjectState => ({
  revision: 0,
  contributionRevision: 0,
  enablementRevision: 0,
  loadedContributionRevision: -1,
  executionRevision: 0,
  loadedEnablementRevision: -1,
  loadedRevision: -1,
  dirtyReason: null,
  invalidatedAt: Number.NEGATIVE_INFINITY,
  invalidatedDuringLoad: false,
  current: null,
  staleView: null,
  loading: null,
  knownSourcePaths: new Set(),
  sampledHealth: new Map(),
  loadCount: 0,
  indexesUntrusted: false,
  lifetime: new AbortController(),
  recordModels: {},
  executions: createProjectRuntimeExecutions(),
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
  const now = performance.now();
  // Synchronous changes can join a pending load before its revision is
  // captured. An isolated change after the quiet period starts a new burst.
  if (state.loading) state.invalidatedDuringLoad = true;
  else if (now - state.invalidatedAt >= RUNTIME_RELOAD_QUIET_MS) state.invalidatedDuringLoad = false;
  state.invalidatedAt = now;
};

// Upgrading several extensions together sends a burst of invalidations, and each wakes readers that
// would start their own full reload. When invalidations arrive while a load is pending, the next
// load waits until they stop for a moment, so the rest of the burst produces one more reload. An
// isolated change and a first load start at once; the bound keeps a steady stream of invalidations
// from starving readers.
const RUNTIME_RELOAD_QUIET_MS = 250;
const RUNTIME_RELOAD_MAX_WAIT_MS = 2_000;

// A caller that just finished a known batch can release the delay for this
// project. The ordinary revision checks still discard any load already in flight.
const flushPendingReload = (state: ProjectState) => {
  state.invalidatedDuringLoad = false;
  state.wakeReload?.();
};

export const waitForQuietInvalidations = async (state: ProjectState) => {
  if (state.current && state.invalidatedDuringLoad) {
    const deadline = performance.now() + RUNTIME_RELOAD_MAX_WAIT_MS;
    while (state.invalidatedDuringLoad) {
      const wait = Math.min(state.invalidatedAt + RUNTIME_RELOAD_QUIET_MS, deadline) - performance.now();
      if (wait <= 0) break;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        state.wakeReload = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      state.wakeReload = undefined;
    }
  }
  // The load starts at the newest revision, so it covers every invalidation that arrived so far.
  state.invalidatedDuringLoad = false;
};

export const invalidateProjectRuntime = (
  states: Map<string, ProjectState>,
  projectId: string,
  reason: RuntimeInvalidationReason,
  options?: { flushPendingReload?: boolean },
) => {
  const state = states.get(projectId);
  if (!state) return 0;
  markDirty(state, reason);
  if (options?.flushPendingReload) flushPendingReload(state);
  if (reason === "project_deleted") {
    // Drop the publication immediately. Admitted calls own their remaining leases.
    state.lifetime.abort(new ExtensionRuntimeProjectMissingError(projectId));
    state.current = null;
    state.executions.replaceBackends();
    states.delete(projectId);
  }
  return 1;
};

export const projectRuntimeState = (states: Map<string, ProjectState>, projectId: string) => {
  const existing = states.get(projectId);
  if (existing) return existing;
  const created = createProjectState();
  states.set(projectId, created);
  return created;
};

export const readReadyRuntimeSnapshot = (state: ProjectState | undefined) =>
  state && !state.lifetime.signal.aborted && !state.indexesUntrusted && state.loadedRevision === state.revision
    ? state.current
    : null;
