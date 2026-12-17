import { captureViewerHost, type ViewerHost } from "../../controllers/resource-viewers/viewer-host-continuity";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { WorkbenchPanelInstance } from "./layout-model";

interface Connection {
  captureConnection(): () => boolean;
  onDisconnect(listener: () => void): () => void;
}

interface Report {
  connection: Connection;
  current(): boolean;
  release(): void;
}

// The host object follows the mounted editor even when a move replaces its widget ID.
const reports = new WeakMap<ViewerHost, Report>();
const subscriptions = new WeakMap<ViewerHost, Set<() => void>>();

export const createUnsavedChangesReporter = (
  workbench: WorkbenchCore,
  placement: WorkbenchPanelInstance,
  connection: Connection,
  projectId?: string,
) => {
  const host = captureViewerHost(workbench, placement.instanceId);
  const viewer = workbench.viewers.capturePlacementContext(placement);
  const connected = connection.captureConnection();
  const current = () => (!projectId || projectId === viewer.projectId) && connected() && viewer.isViewerCurrent();
  const notify = () => {
    for (const listener of subscriptions.get(host) ?? []) listener();
  };

  return (unsaved: boolean) => {
    if (!current()) throw new Error("The calling editor is no longer open");
    const previous = reports.get(host);
    if (!unsaved) {
      if (previous?.connection === connection) previous.release();
      return;
    }
    if (previous?.connection === connection && previous.current()) return;
    previous?.release();
    const release = () => {
      unsubscribe();
      reports.delete(host);
      notify();
    };
    const unsubscribe = connection.onDisconnect(release);
    reports.set(host, { connection, current, release });
    notify();
  };
};

export const hasPlacementUnsavedChanges = (workbench: WorkbenchCore, placement: { widgetId: string }) =>
  reports.get(captureViewerHost(workbench, placement.widgetId))?.current() ?? false;

export const subscribePlacementUnsavedChanges = (workbench: WorkbenchCore, widgetId: string, listener: () => void) => {
  const host = captureViewerHost(workbench, widgetId);
  const listeners = subscriptions.get(host) ?? new Set<() => void>();
  subscriptions.set(host, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
