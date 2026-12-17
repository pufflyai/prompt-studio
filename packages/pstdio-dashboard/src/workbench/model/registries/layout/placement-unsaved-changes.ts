import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { WorkbenchLayout } from "./layout-types";

/** The live guest connection that owns a report. Its disconnect removes the report. */
export interface UnsavedChangesConnection {
  onDisconnect(listener: () => void): () => void;
}

interface UnsavedReport {
  projectId?: string | null;
  resourceKey?: string;
  connection: UnsavedChangesConnection;
  release(): void;
}

interface UnsavedChangesState {
  reports: Map<string, UnsavedReport>;
  listeners: Set<() => void>;
  stopLayout?: () => void;
}

type UnsavedChangesWorkbench = Pick<WorkbenchCore, "layout" | "pages">;

// Transient presentation only: reports live with the editor's connection and never enter saved layouts.
const states = new WeakMap<object, UnsavedChangesState>();

const stateFor = (workbench: UnsavedChangesWorkbench) => {
  let state = states.get(workbench.layout.store);
  if (!state) {
    state = { reports: new Map(), listeners: new Set() };
    states.set(workbench.layout.store, state);
  }
  return state;
};

const notify = (state: UnsavedChangesState) => {
  for (const listener of state.listeners) listener();
};

const findPlacement = (layout: WorkbenchLayout, widgetId: string) => {
  for (const region of Object.values(layout.regions)) {
    const placement = region.widgets.find((widget) => widget.widgetId === widgetId);
    if (placement) return placement;
  }
  return undefined;
};

const remove = (state: UnsavedChangesState, widgetId: string) => {
  const report = state.reports.get(widgetId);
  if (!report) return false;
  state.reports.delete(widgetId);
  report.release();
  if (state.reports.size === 0) {
    state.stopLayout?.();
    state.stopLayout = undefined;
  }
  return true;
};

// Rebinding a live view to another resource ends the old report; moving or hiding the tab does not.
const watchRebinds = (workbench: UnsavedChangesWorkbench, state: UnsavedChangesState) => {
  if (state.stopLayout) return;
  state.stopLayout = workbench.layout.store.subscribe(({ layout }) => {
    let changed = false;
    for (const [widgetId, report] of [...state.reports]) {
      const placement = findPlacement(layout, widgetId);
      if (placement && resourceKey(placement.resource) !== report.resourceKey) changed = remove(state, widgetId) || changed;
    }
    if (changed) notify(state);
  });
};

export const setPlacementUnsavedChanges = (
  workbench: UnsavedChangesWorkbench,
  input: {
    widgetId: string;
    resource?: ResourceRef;
    connection: UnsavedChangesConnection;
    unsaved: boolean;
  },
) => {
  const state = stateFor(workbench);
  const current = state.reports.get(input.widgetId);
  if (!input.unsaved) {
    // Only the reporting connection may clear its own dot.
    if (current?.connection === input.connection && remove(state, input.widgetId)) notify(state);
    return;
  }
  const projectId = workbench.pages.store.getState().projectId;
  const key = resourceKey(input.resource);
  if (current?.connection === input.connection && current.resourceKey === key && current.projectId === projectId)
    return;
  if (current) remove(state, input.widgetId);
  let released = false;
  const stopDisconnect = input.connection.onDisconnect(() => {
    if (state.reports.get(input.widgetId) === report && remove(state, input.widgetId)) notify(state);
  });
  const report: UnsavedReport = {
    projectId,
    resourceKey: key,
    connection: input.connection,
    release: () => {
      if (released) return;
      released = true;
      stopDisconnect();
    },
  };
  state.reports.set(input.widgetId, report);
  watchRebinds(workbench, state);
  notify(state);
};

export const hasPlacementUnsavedChanges = (
  workbench: UnsavedChangesWorkbench,
  placement: { widgetId: string; resource?: ResourceRef },
) => {
  const report = states.get(workbench.layout.store)?.reports.get(placement.widgetId);
  return (
    report !== undefined &&
    report.projectId === workbench.pages.store.getState().projectId &&
    report.resourceKey === resourceKey(placement.resource)
  );
};

export const subscribePlacementUnsavedChanges = (workbench: UnsavedChangesWorkbench, listener: () => void) => {
  const state = stateFor(workbench);
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
};
