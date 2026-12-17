import { resourceKey } from "@pstdio/sdk/extensions";
import { captureViewerHost, type ViewerHost } from "../../controllers/resource-viewers/viewer-host-continuity";
import { currentViewerSource } from "../../controllers/resource-viewers/viewer-source";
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
  const source = placement.placementIdentity && currentViewerSource(workbench, placement.placementIdentity, host);
  const matches =
    resourceKey(source?.resource) === resourceKey(placement.resource) &&
    source?.resource?.device?.ownerId === placement.resource?.device?.ownerId &&
    source?.resource?.device?.id === placement.resource?.device?.id &&
    (!projectId || projectId === viewer.projectId);
  // React renders new adapters before the departing frame unbinds. Acquire the
  // connection on the first admitted call, after the new guest has connected.
  let connected: (() => boolean) | undefined;
  const current = () => {
    connected ??= connection.captureConnection();
    return matches && viewer.isViewerCurrent() && connection.isConnected() && connected();
  };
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
    active.set(connection, { current, release });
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
