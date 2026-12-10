import { createCollectionSelection } from "@/lib/sync/collection-selection";
import { getRuntimeCollections, isInitialCollectionsSyncComplete } from "@/lib/sync/collections";
import type { DashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { createWorkbenchStore, type WorkbenchCore } from "@/workbench/public/index";
import { findDashboardProjectRow, listVisibleDashboardProjectIds } from "./data/project-data";
import { closeProjectTab, openProjectTab, reconcileProjectTabs, reorderProjectTab } from "./desktop-project-tabs";
import type { DesktopProjectTabs } from "./project-selection-sync";

const persistenceErrorId = "dashboard.project-tabs.persistence-error";

export interface DesktopProjectWorkbench {
  /** Stable React identity; a reopened project gets a new workbench and a new key. */
  key: number;
  /** The project this workbench shows for its whole life. Without one, it shows project selection. */
  projectId: string | undefined;
  workbench: WorkbenchCore | undefined;
}

interface DesktopProjectTabsState {
  projectIds: readonly string[];
  workbenches: readonly DesktopProjectWorkbench[];
  active: DesktopProjectWorkbench | undefined;
}

interface StartDesktopProjectTabsInput {
  createWorkbench: (projectId: string | undefined, active: boolean, projectTabs: DesktopProjectTabs) => WorkbenchCore;
  persistence: DashboardProjectSelectionPersistence;
  projectId: string | undefined;
  onWorkbenchError?: (projectId: string | undefined, error: unknown) => void;
}

/**
 * Owns the desktop window's project tabs and one workbench per visited open tab. Only this
 * controller changes which workbench is visible; a workbench never switches to another project.
 */
export class DesktopProjectTabsController {
  readonly #store = createWorkbenchStore<DesktopProjectTabsState>({
    name: "dashboard.project-tabs",
    initialState: { projectIds: [], workbenches: [], active: undefined },
  });
  readonly #persist: (state: { projectIds: string[] }) => Promise<void>;
  #start: StartDesktopProjectTabsInput | undefined;
  #nextKey = 0;
  #stopWaiting: (() => void) | undefined;
  readonly #moving = new Map<string, symbol>();
  // Released workbenches are disposed after React stops rendering them.
  #released: DesktopProjectWorkbench[] = [];
  readonly #closing = new Map<WorkbenchCore, { entry: DesktopProjectWorkbench; pending: Promise<void> }>();

  constructor(projectIds: string[], persist: (state: { projectIds: string[] }) => Promise<void>) {
    this.#store.setState({ projectIds: [...projectIds] });
    this.#persist = persist;
  }

  getProjectIds = () => this.#store.getState().projectIds;
  subscribe = (listener: () => void) => this.#store.subscribeSelector((state) => state.projectIds, listener);
  getState = () => this.#store.getState();
  subscribeState = (listener: () => void) => this.#store.subscribe(listener);
  getActiveWorkbench = () => this.#store.getState().active?.workbench;

  /** Creates the visible workbench. Restored tabs load when first selected. */
  start(input: StartDesktopProjectTabsInput) {
    this.#start = input;
    const active = this.#create(input.projectId, true);
    this.#store.setState({ workbenches: [active], active }, false, "startProjectTabs");
  }

  select(projectId: string) {
    this.#stopWaiting?.();
    this.#stopWaiting = undefined;
    if (findDashboardProjectRow(projectId)) {
      this.#updateTabs(openProjectTab(this.getProjectIds(), projectId));
      this.#show(projectId);
      return;
    }
    // A project created in this window is selected before its row syncs; open its tab once it arrives.
    const selection = createCollectionSelection(getRuntimeCollections(), { tables: ["projects"] });
    const unsubscribe = selection.subscribe(() => {
      if (findDashboardProjectRow(projectId)) this.select(projectId);
    });
    this.#stopWaiting = unsubscribe;
  }

  /** Shows project selection, for example after the visible project is deleted. */
  clear() {
    this.#stopWaiting?.();
    this.#stopWaiting = undefined;
    this.#show(undefined);
  }

  close(projectId: string) {
    const selected = this.#store.getState().active?.projectId;
    const next = closeProjectTab(this.getProjectIds(), projectId, selected);
    this.#updateTabs(next.projectIds);
    if (selected !== projectId) this.#release((entry) => entry.projectId === projectId);
    else if (next.selectedProjectId) this.select(next.selectedProjectId);
    else this.#show(undefined);
  }

  async moveToWindow(projectId: string, openWindow: (projectId: string) => Promise<void>) {
    if (!this.getProjectIds().includes(projectId) || this.#moving.has(projectId)) return;
    const move = Symbol();
    this.#moving.set(projectId, move);
    try {
      await openWindow(projectId);
      if (this.#moving.get(projectId) === move) this.close(projectId);
    } finally {
      if (this.#moving.get(projectId) === move) this.#moving.delete(projectId);
    }
  }

  reorder(projectId: string, targetId: string) {
    this.#updateTabs(reorderProjectTab(this.getProjectIds(), projectId, targetId));
  }

  retry(entry: DesktopProjectWorkbench) {
    if (this.#store.getState().active !== entry) return;
    const replacement = this.#create(entry.projectId, false);
    this.#replace(entry, replacement);
  }

  fail(entry: DesktopProjectWorkbench) {
    if (!entry.workbench || !this.#store.getState().workbenches.includes(entry)) return;
    this.#replace(entry, { ...entry, workbench: undefined });
  }

  connect() {
    const syncProjects = () => {
      if (!isInitialCollectionsSyncComplete()) return;
      const previous = this.getProjectIds();
      const remaining = reconcileProjectTabs(previous, listVisibleDashboardProjectIds());
      this.#updateTabs(remaining);
      this.#release((entry) => entry.projectId !== undefined && !remaining.includes(entry.projectId));
      const selected = this.#store.getState().active?.projectId;
      if (!selected) return;
      if (findDashboardProjectRow(selected)) {
        this.#updateTabs(openProjectTab(this.getProjectIds(), selected));
        return;
      }
      const index = previous.indexOf(selected);
      const candidates = [...previous.slice(index + 1), ...previous.slice(0, index).reverse()];
      const fallback = candidates.find((id) => remaining.includes(id));
      if (fallback) this.select(fallback);
      else this.clear();
    };
    const unsubscribe = createCollectionSelection(getRuntimeCollections(), { tables: ["projects"] }).subscribe(
      syncProjects,
    );
    syncProjects();
    return { dispose: unsubscribe };
  }

  /** Disposes the workbenches that are no longer rendered. */
  disposeReleased() {
    for (const entry of this.#released.splice(0)) this.#disposeWorkbench(entry);
  }

  async dispose() {
    // Include a previously released tab whose required document work is still draining.
    // Calling dispose again preserves the workbench's explicit retry contract.
    const previous = [...this.#closing.values()];
    this.#moving.clear();
    this.#stopWaiting?.();
    this.#stopWaiting = undefined;
    for (const entry of this.#store.getState().workbenches) this.#queueRelease(entry);
    this.#store.setState({ workbenches: [], active: undefined }, false, "disposeProjectTabs");
    for (const { entry } of previous) this.#disposeWorkbench(entry);
    this.disposeReleased();
    const results = await Promise.allSettled([...this.#closing.values()].map(({ pending }) => pending));
    const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    if (errors.length === 1) throw errors[0];
    if (errors.length)
      throw Object.assign(new AggregateError(errors, "Project workbenches did not finish closing"), {
        retryable: errors.some((error) => error?.retryable === true),
      });
  }

  #disposeWorkbench(entry: DesktopProjectWorkbench) {
    const { workbench, projectId } = entry;
    if (!workbench) return;
    const pending = workbench.dispose();
    if (this.#closing.get(workbench)?.pending === pending) return;
    this.#closing.set(workbench, { entry, pending });
    void pending.then(
      () => {
        if (this.#closing.get(workbench)?.pending === pending) this.#closing.delete(workbench);
      },
      (error) => {
        // Full teardown propagates errors to its awaiting owner; there is no project UI to recover.
        if (this.#store.getState().active) this.#start?.onWorkbenchError?.(projectId, error);
      },
    );
  }

  #create(projectId: string | undefined, active: boolean): DesktopProjectWorkbench {
    if (!this.#start) throw new Error("Desktop project tabs have not started");
    const key = this.#nextKey++;
    // A background or replaced workbench can finish async work after its tab loses ownership.
    const visible = () => {
      const { active } = this.#store.getState();
      return active?.key === key && active.workbench?.activation.isActive();
    };
    try {
      const workbench = this.#start.createWorkbench(projectId, active, {
        select: (target) => {
          if (visible()) this.select(target);
        },
        clear: () => {
          if (visible()) this.clear();
        },
      });
      return { key, projectId, workbench };
    } catch (error) {
      this.#start.onWorkbenchError?.(projectId, error);
      return { key, projectId, workbench: undefined };
    }
  }

  #queueRelease(entry: DesktopProjectWorkbench) {
    if (entry.workbench) this.#released.push(entry);
  }

  #replace(entry: DesktopProjectWorkbench, replacement: DesktopProjectWorkbench) {
    const { active, workbenches } = this.#store.getState();
    entry.workbench?.activation.setActive(false);
    replacement.workbench?.activation.setActive(active === entry);
    this.#queueRelease(entry);
    this.#store.setState(
      {
        active: active === entry ? replacement : active,
        workbenches: workbenches.map((candidate) => (candidate === entry ? replacement : candidate)),
      },
      false,
      "replaceProjectWorkbench",
    );
  }

  #isRetained(entry: DesktopProjectWorkbench) {
    return entry.projectId !== undefined && this.getProjectIds().includes(entry.projectId);
  }

  #show(projectId: string | undefined) {
    const { active, workbenches } = this.#store.getState();
    this.#start?.persistence.setSelectedProjectId(projectId);
    if (active && active.projectId === projectId) return;
    const existing = workbenches.find((entry) => entry.projectId === projectId);
    const next = existing ?? this.#create(projectId, false);
    // Exactly one workbench is active: deactivate the previous one first.
    active?.workbench?.activation.setActive(false);
    next.workbench?.activation.setActive(true);
    const kept = workbenches.filter((entry) => entry === next || entry !== active || this.#isRetained(entry));
    if (active && !kept.includes(active)) this.#queueRelease(active);
    this.#store.setState(
      { workbenches: existing ? kept : [...kept, next], active: next },
      false,
      "showProjectWorkbench",
    );
  }

  // Releases background workbenches; the visible one is released only by showing another.
  #release(matches: (entry: DesktopProjectWorkbench) => boolean) {
    const { active, workbenches } = this.#store.getState();
    const released = workbenches.filter((entry) => matches(entry) && entry !== active);
    if (released.length === 0) return;
    for (const entry of released) this.#queueRelease(entry);
    this.#store.setState(
      { workbenches: workbenches.filter((entry) => !released.includes(entry)) },
      false,
      "releaseProjectWorkbench",
    );
  }

  #updateTabs(projectIds: readonly string[]) {
    const current = this.getProjectIds();
    if (projectIds.length === current.length && projectIds.every((id, index) => current[index] === id)) return;
    // Closing a tab invalidates its move, even if the same project is opened again.
    for (const projectId of this.#moving.keys()) {
      if (!projectIds.includes(projectId)) this.#moving.delete(projectId);
    }
    this.#store.setState({ projectIds }, false, "updateProjectTabs");
    void this.#persist({ projectIds: [...projectIds] }).then(
      () => {
        for (const entry of this.#store.getState().workbenches)
          entry.workbench?.notifications.dismiss(persistenceErrorId);
      },
      (error: unknown) => {
        console.error("[dashboard.project-tabs] Could not save project tabs.", error);
        this.getActiveWorkbench()?.notifications.show({
          id: persistenceErrorId,
          level: "error",
          title: "Could not save project tabs",
          message:
            "Check that Prompt Studio can write to its application data folder, then open or close a tab to try saving again. Your latest tab order may not survive a restart.",
        });
      },
    );
  }
}
