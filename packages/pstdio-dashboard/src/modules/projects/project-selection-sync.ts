import { getRuntimeCollections, isInitialCollectionsSyncComplete } from "@/lib/sync/collections";
import type { SelectProjectInput } from "@/shared/app/commands";
import {
  clearDashboardProjectSelection,
  getDashboardSelectedProjectId,
  selectDashboardProject,
} from "@/shared/app/project-context";
import type { DashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { getRuntimePaintCache } from "@/shared/extensions/first-paint/runtime-paint-cache";
import { subscribeDashboardData } from "@/shared/sync/dashboard-rows";
import { batchWorkbenchChanges, type WorkbenchModuleContext } from "@/workbench/public/index";
import { createDashboardProjects, findDashboardProject } from "./data/project-data";

export type DashboardProjectSelectionContext = {
  context: Pick<WorkbenchModuleContext["context"], "delete" | "set">;
};

const projectSelectionOverlayWidgetIds = new Set<string>([
  dashboardWidgetIds.projectPicker,
  dashboardWidgetIds.createProject,
]);

export const closeProjectSelectionOverlays = (ctx: WorkbenchModuleContext) => {
  const overlayWidgets = ctx.layout.getLayout().regions.overlay.widgets;

  for (const placement of overlayWidgets) {
    if (placement.viewId && projectSelectionOverlayWidgetIds.has(placement.viewId)) {
      ctx.overlays.closeOverlay(placement.widgetId);
    }
  }
};

export const resetProjectModeOnProjectChange = (
  ctx: WorkbenchModuleContext,
  previousProjectId: string | undefined,
  nextProjectId: string,
) => {
  if (previousProjectId === nextProjectId) return;
  ctx.modes.setActiveMode(undefined);
};

const validateProjectSelection = (input: SelectProjectInput) => {
  const project = input?.project;
  if (!project || typeof project.id !== "string" || project.id.trim().length === 0) {
    throw new Error("Project selection requires a project ID");
  }
  if (typeof project.name !== "string" || project.name.trim().length === 0) {
    throw new Error("Project selection requires a project name");
  }
  return project;
};

export interface DesktopProjectTabs {
  select(projectId: string): void;
  clear(): void;
}

// Desktop shows each project in its own workbench, so selecting one shows its tab.
export const selectProjectTab = (
  ctx: WorkbenchModuleContext,
  projectTabs: DesktopProjectTabs,
  input: SelectProjectInput,
) => {
  const project = validateProjectSelection(input);
  closeProjectSelectionOverlays(ctx);
  projectTabs.select(project.id);
};

export const selectProject = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
  input: SelectProjectInput,
) => {
  const project = validateProjectSelection(input);
  getRuntimePaintCache(getRuntimeCollections()).put(project.id, "project-presentation", {
    id: project.id,
    name: project.name,
  });
  // Closing creation can trigger automatic selection; observers need the completed project transition.
  batchWorkbenchChanges(() => {
    const previousProjectId = getDashboardSelectedProjectId(ctx);

    closeProjectSelectionOverlays(ctx);
    if (previousProjectId === project.id) return;

    // Detach the outgoing page before extension teardown can save a Start fallback over it.
    ctx.pageLocations.clearProject();
    resetProjectModeOnProjectChange(ctx, previousProjectId, project.id);
    selectDashboardProject(selectedProjectContext, project, persistence);
    if (ctx.views.getView(dashboardWidgetIds.dashboardSidenav))
      ctx.views.refreshView(dashboardWidgetIds.dashboardSidenav);
  });
};

export const clearSelectedProject = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
) => {
  closeProjectSelectionOverlays(ctx);
  ctx.pageLocations.clearProject();
  clearDashboardProjectSelection(selectedProjectContext, persistence);
  ctx.modes.setActiveMode("project-selection");
};

const selectInitialProject = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
  initialProjectId?: string,
) => {
  const projectId = initialProjectId ?? persistence?.getSelectedProjectId();
  if (!projectId || getDashboardSelectedProjectId(ctx)) return undefined;

  const project =
    findDashboardProject(projectId) ??
    (!isInitialCollectionsSyncComplete()
      ? (getRuntimePaintCache(getRuntimeCollections()).get(projectId, "project-presentation") as
          | { id: string; name: string }
          | undefined)
      : undefined);
  if (!project || project.id !== projectId || typeof project.name !== "string") return undefined;

  selectProject(ctx, selectedProjectContext, persistence, { project });
  return project;
};

export const registerInitialProjectSelection = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
  initialProjectId?: string,
  onMissing?: (id: string) => void,
) => {
  const notifyMissing = () => {
    if (initialProjectId) onMissing?.(initialProjectId);
    persistence?.setSelectedProjectId(undefined);
  };
  if (!initialProjectId && !persistence?.getSelectedProjectId()) return undefined;
  if (selectInitialProject(ctx, selectedProjectContext, persistence, initialProjectId)) return undefined;
  if (isInitialCollectionsSyncComplete()) {
    notifyMissing();
    return undefined;
  }

  const unsubscribeDashboardData = subscribeDashboardData(() => {
    if (getDashboardSelectedProjectId(ctx)) {
      unsubscribeDashboardData();
      return;
    }

    if (selectInitialProject(ctx, selectedProjectContext, persistence, initialProjectId)) {
      unsubscribeDashboardData();
      return;
    }

    if (isInitialCollectionsSyncComplete()) {
      notifyMissing();
      unsubscribeDashboardData();
    }
  });

  return { dispose: unsubscribeDashboardData };
};

export const registerSelectedProjectDeletionSync = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
) => {
  const syncSelectedProject = (change?: { table?: string }) => {
    if (change?.table && change.table !== "projects") return;
    if (!isInitialCollectionsSyncComplete()) return;

    const currentProjectId = getDashboardSelectedProjectId(ctx);
    if (!currentProjectId || findDashboardProject(currentProjectId)) return;
    getRuntimePaintCache(getRuntimeCollections()).clearProject(currentProjectId);
    clearSelectedProject(ctx, selectedProjectContext, persistence);
  };

  syncSelectedProject();
  const unsubscribeDashboardData = subscribeDashboardData(syncSelectedProject);
  return { dispose: unsubscribeDashboardData };
};

const selectOnlySyncedProject = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
) => {
  if (getDashboardSelectedProjectId(ctx)) return false;
  if (!isInitialCollectionsSyncComplete()) return false;
  if (
    ctx.layout
      .getLayout()
      .regions.overlay.widgets.some((placement) => placement.viewId === dashboardWidgetIds.createProject)
  )
    return false;

  const projects = createDashboardProjects();
  if (projects.length !== 1) return false;

  selectProject(ctx, selectedProjectContext, persistence, { project: projects[0] });
  return true;
};

export const registerSingleProjectSelectionSync = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
) => {
  selectOnlySyncedProject(ctx, selectedProjectContext, persistence);

  const unsubscribeDashboardData = subscribeDashboardData((change) => {
    if (change?.table && change.table !== "projects") return;
    selectOnlySyncedProject(ctx, selectedProjectContext, persistence);
  });

  const unsubscribeLayout = ctx.layout.store.subscribeSelector(
    (state) =>
      state.layout.regions.overlay.widgets.some((placement) => placement.viewId === dashboardWidgetIds.createProject),
    (setupOpen) => {
      if (!setupOpen) selectOnlySyncedProject(ctx, selectedProjectContext, persistence);
    },
  );
  return {
    dispose() {
      unsubscribeDashboardData();
      unsubscribeLayout();
    },
  };
};
