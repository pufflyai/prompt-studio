import { isInitialCollectionsSyncComplete, subscribeCollections } from "@/lib/sync/collections";
import { createDashboardResource } from "@/shared/app/resources";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import {
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import { openDashboardResource } from "@/shared/workbench/resource-openers";
import { type ResourceRef, standardResourceIcons } from "@/workbench/public/index";
import { getLocalProjectDeletion } from "./data/local-project-deletion";
import { findDashboardProjectRow } from "./data/project-data";
import type { DesktopProjectTabsController } from "./desktop-project-tabs-controller";

interface ResourceLinkBridge {
  onResourceLink: (listener: () => void) => () => void;
  takeResourceLink: () => Promise<ResourceRef | undefined>;
}

const hasResourceLinks = (value: unknown): value is ResourceLinkBridge =>
  Boolean(
    value &&
      typeof value === "object" &&
      "onResourceLink" in value &&
      typeof value.onResourceLink === "function" &&
      "takeResourceLink" in value &&
      typeof value.takeResourceLink === "function",
  );

/** An invite link opens a whole project, which this device may not have yet. */
const openProjectLink = (tabs: DesktopProjectTabsController, projectId: string) => {
  if (findDashboardProjectRow(projectId) && !getLocalProjectDeletion().hidden(projectId)) {
    tabs.select(projectId);
    return;
  }
  const title = "Shared project";
  tabs.getActiveWorkbench()?.overlays.openOverlay(dashboardWidgetIds.sharedProject, {
    title,
    resource: createDashboardResource("project", projectId, title, standardResourceIcons.project, projectId),
  });
};

const openLink = (tabs: DesktopProjectTabsController, resource: ResourceRef) => {
  const { projectId } = resource;
  if (projectId && resource.type === "project" && resource.extensionId === "pstdio") {
    openProjectLink(tabs, projectId);
    return;
  }
  if (!projectId || !findDashboardProjectRow(projectId) || getLocalProjectDeletion().hidden(projectId)) {
    tabs
      .getActiveWorkbench()
      ?.notifications.show({ level: "error", title: "The linked project is unavailable on this device." });
    return;
  }
  tabs.select(projectId);
  const workbench = tabs.getActiveWorkbench();
  if (!workbench) return;
  const controller = new AbortController();
  const stop = () => {
    controller.abort();
    unsubscribe();
    stopWatchingTab();
    panelChange.dispose();
    pageChange.dispose();
    targetChange.dispose();
  };
  const openWhenReady = () => {
    if (getDashboardExtensionsRegisteredProjectId(workbench) !== projectId) return;
    unsubscribe();
    // Let project bootstrap finish restoring its initial page first.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        pageChange.dispose();
        targetChange.dispose();
        await openDashboardResource(workbench, resource, controller.signal);
      } catch {
        if (!controller.signal.aborted)
          workbench.notifications.show({ level: "error", title: "Could not open the linked resource." });
      } finally {
        stop();
      }
    });
  };
  const stopWatchingTab = tabs.subscribeState(() => {
    if (tabs.getActiveWorkbench() !== workbench) stop();
  });
  const panelChange = workbench.layout.onDidActivatePanel((panel) => {
    if (workbench.layout.getActivePanel("main")?.instanceId === panel.instanceId) stop();
  });
  const pageChange = workbench.pageLocations.onDidNavigate(stop);
  const targetChange = workbench.navigation.onDidOpenTarget(stop);
  const unsubscribe = subscribeDashboardExtensionsRegisteredProject(workbench, openWhenReady);
  openWhenReady();
  return stop;
};

// The project picker, unlike a project tab, is disposed when a project opens.
// Wait for its creation form to close so an incoming link cannot discard a draft.
const openAfterDraft = (tabs: DesktopProjectTabsController, resource: ResourceRef) => {
  const active = tabs.getState().active;
  const picker = active?.workbench;
  const creating = () =>
    picker?.layout
      .getLayout()
      .regions.overlay.widgets.some((entry) => entry.viewId === dashboardWidgetIds.createProject);
  if (active?.projectId || !picker || !creating()) return openLink(tabs, resource);
  let stop: (() => void) | undefined;
  let cancelled = false;
  const unsubscribe = picker.layout.store.subscribeSelector(creating, (open) => {
    if (open) return;
    unsubscribe();
    queueMicrotask(() => {
      if (!cancelled && tabs.getActiveWorkbench() === picker) stop = openLink(tabs, resource);
    });
  });
  return () => {
    cancelled = true;
    unsubscribe();
    stop?.();
  };
};

export const connectDesktopResourceLinks = (bridge: unknown, tabs: DesktopProjectTabsController) => {
  if (!hasResourceLinks(bridge)) return;
  let disposed = false;
  let cancel: (() => void) | undefined;
  const receive = async () => {
    if (!isInitialCollectionsSyncComplete()) return;
    try {
      const resource = await bridge.takeResourceLink();
      if (disposed || !resource) return;
      cancel?.();
      cancel = openAfterDraft(tabs, resource);
    } catch {
      if (!disposed)
        tabs.getActiveWorkbench()?.notifications.show({ level: "error", title: "Could not open the link." });
    }
  };
  const unsubscribe = bridge.onResourceLink(receive);
  const stopSync = subscribeCollections(() => {
    if (!isInitialCollectionsSyncComplete()) return;
    stopSync();
    void receive();
  });
  if (isInitialCollectionsSyncComplete()) {
    stopSync();
    void receive();
  }
  return () => {
    disposed = true;
    stopSync();
    unsubscribe();
    cancel?.();
  };
};
