import { viewerBindingKey } from "../../controllers/resource-viewers/viewer-captures";
import { captureViewerHost, type ViewerHost } from "../../controllers/resource-viewers/viewer-host-continuity";
import { openViewerSource } from "../../controllers/resource-viewers/viewer-source";
import type { WorkbenchCore } from "../../workbench-core-types";
import type { WorkbenchPanelInstance } from "./layout-model";

interface Connection {
  isConnected(): boolean;
  captureConnection(): () => boolean;
  onDisconnect(listener: () => void): () => void;
}

interface Report {
  current(): boolean;
  release(): void;
}

// The host object follows the mounted editor even when a move replaces its widget ID.
const reports = new WeakMap<ViewerHost, Map<Connection, Report>>();
const subscriptions = new WeakMap<ViewerHost, Set<() => void>>();

export const createUnsavedChangesReporter = (
  workbench: WorkbenchCore,
  placement: WorkbenchPanelInstance,
  connection: Connection,
  projectId?: string,
) => {
  const host = captureViewerHost(workbench, placement.instanceId);
  const viewer = workbench.viewers.capturePlacementContext(placement);
  const source = placement.placementIdentity && openViewerSource(workbench, placement.placementIdentity, host);
  const identity =
    source && ("identity" in source ? source.identity : (host.placementIdentity ?? placement.placementIdentity));
  const matches =
    !!source &&
    viewerBindingKey(workbench, source.resource, identity) ===
      viewerBindingKey(workbench, placement.resource, identity) &&
    (!projectId || projectId === viewer.projectId);
  // ExtensionFrame admits only its live window. A restart can reuse this adapter,
  // so bind each report (not the adapter) to the admitted connection.
  const current = () => matches && viewer.isViewerCurrent() && connection.isConnected();
  const notify = () => {
    for (const listener of subscriptions.get(host) ?? []) listener();
  };

  return (unsaved: boolean) => {
    if (!current()) throw new Error("The calling editor is no longer open");
    const active = reports.get(host) ?? new Map<Connection, Report>();
    const previous = active.get(connection);
    if (!unsaved) {
      previous?.release();
      return;
    }
    if (previous?.current()) return;
    previous?.release();
    const release = () => {
      unsubscribe();
      active.delete(connection);
      notify();
    };
    const unsubscribe = connection.onDisconnect(release);
    const connected = connection.captureConnection();
    active.set(connection, { current: () => connected() && current(), release });
    reports.set(host, active);
    notify();
  };
};

export const hasPlacementUnsavedChanges = (workbench: WorkbenchCore, placement: { widgetId: string }) => {
  const active = reports.get(captureViewerHost(workbench, placement.widgetId));
  for (const report of active?.values() ?? []) if (report.current()) return true;
  return false;
};

export const subscribePlacementUnsavedChanges = (workbench: WorkbenchCore, widgetId: string, listener: () => void) => {
  const host = captureViewerHost(workbench, widgetId);
  const listeners = subscriptions.get(host) ?? new Set<() => void>();
  subscriptions.set(host, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
