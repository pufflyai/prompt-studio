import { LoadingState } from "@pstdio/ui";
import { Suspense } from "react";
import { dashboardCommandIds, type SelectProjectInput } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import type { DashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { lazyPanel } from "@/shared/components/lazy-panel";
import { getProjectSetupRequests } from "@/shared/projects/project-setup-requests";
import {
  standardResourceIcons,
  type WorkbenchModuleContext,
  type WorkbenchModuleContribution,
  workbenchCommandPaletteMenuPath,
} from "@/workbench/public/index";
import { ProjectPickerWidget } from "./components/project-picker-widget";
import { getLocalProjectDeletion } from "./data/local-project-deletion";
import { createDashboardProjects } from "./data/project-data";
import { registerProjectCloudStatus } from "./project-cloud-status";
import { registerProjectOpening } from "./project-opening";
import {
  clearSelectedProject,
  closeProjectSelectionOverlays,
  type DashboardProjectSelectionContext,
  type DesktopProjectTabs,
  registerInitialProjectSelection,
  registerSelectedProjectDeletionSync,
  registerSingleProjectSelectionSync,
  selectProject,
  selectProjectTab,
} from "./project-selection-sync";
import { registerProjectSetupCommand } from "./project-setup-command";
import { registerCloudProjectChoice } from "./register-cloud-project-choice";

const CreateProjectWidget = lazyPanel(async () => ({
  default: (await import("./components/create-project-widget")).CreateProjectWidget,
}));

const ProjectFolderWidget = lazyPanel(async () => ({
  default: (await import("./components/project-folder-widget")).ProjectFolderWidget,
}));

interface CreateProjectsModuleInput {
  onProjectOpening?: (project: Promise<{ id: string; created?: boolean }>) => Promise<void>;
  initialProjectId?: string;
  projectSelectionPersistence?: DashboardProjectSelectionPersistence;
  projectTabs?: DesktopProjectTabs;
}

const requiredProjectPickerOverlay = "dashboard-workbench.required-project-picker";

const registerProjectWidgets = (ctx: WorkbenchModuleContext, input: CreateProjectsModuleInput) => {
  ctx.views.registerView({
    id: dashboardWidgetIds.projectPicker,
    title: "Projects",
    body: {
      kind: "react",
      render: (input) => <ProjectPickerWidget key={input.instance.instanceId} input={input} />,
    },
  });
  const projectPickerConfig = {
    size: "lg",
    placement: "center",
    scrollBehavior: "inside",
    closeOnInteractOutside: false,
    // The picker's own search header (with its close button) heads the dialog, so no "Projects" title sits above it.
    showHeader: false,
  };
  ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.projectPicker,
    viewId: dashboardWidgetIds.projectPicker,
    config: projectPickerConfig,
  });
  ctx.overlays.registerOverlay({
    id: requiredProjectPickerOverlay,
    viewId: dashboardWidgetIds.projectPicker,
    closable: false,
    config: projectPickerConfig,
  });

  ctx.views.registerView({
    id: dashboardWidgetIds.createProject,
    title: "Create project",
    body: {
      kind: "react",
      render: (panelInput) => (
        <Suspense fallback={<LoadingState />}>
          <CreateProjectWidget input={panelInput} onProjectOpening={input.onProjectOpening} />
        </Suspense>
      ),
    },
  });
  ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.createProject,
    viewId: dashboardWidgetIds.createProject,
    config: {
      placement: "center",
      scrollBehavior: "inside",
      closeOnInteractOutside: false,
      contentWidth: "folder-picker-width",
      contentHeight: "folder-picker-height",
      contentMaxWidth: "calc(100vw - {spacing.xl})",
      contentMaxHeight: "calc(100dvh - {spacing.xl})",
    },
  });
};

// Explicit folder selection remains available before automatic project opening.
const registerProjectFolder = (ctx: WorkbenchModuleContext) => {
  ctx.views.registerView({
    id: dashboardWidgetIds.projectFolder,
    title: "Project folder",
    body: {
      kind: "react",
      render: (input) => (
        <Suspense fallback={<LoadingState />}>
          <ProjectFolderWidget input={input} />
        </Suspense>
      ),
    },
  });
  ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.projectFolder,
    viewId: dashboardWidgetIds.projectFolder,
    config: { size: "md", placement: "center", closeOnInteractOutside: false },
  });
  ctx.commands.registerCommand(
    {
      id: dashboardCommandIds.chooseProjectFolder,
      label: "Choose project folder",
      category: "Projects",
      icon: "Folder",
    },
    { execute: () => ctx.overlays.openOverlay(dashboardWidgetIds.projectFolder, { title: "Project folder" }) },
  );
};

const registerProjectSelectionMode = (ctx: WorkbenchModuleContext) => {
  ctx.modes.registerMode({
    id: "project-selection",
    label: "Projects",
    chrome: { nav: false, sidenav: false, activity: false, status: false },
    floatingPanels: "hidden",
    panels: [],
    regionSettings: { main: { showHeader: false, acceptsTabs: false } },
    activate: () => undefined,
    enter: (modeCtx) => {
      const instanceId = modeCtx.overlays.openOverlay(requiredProjectPickerOverlay, { title: "Projects" });
      return { dispose: () => modeCtx.overlays.closeOverlay(instanceId) };
    },
  });
};

const registerProjects = (ctx: WorkbenchModuleContext) => {
  ctx.resources.registerKind({ kind: "project", label: "Project", icon: standardResourceIcons.project });

  ctx.resources.registerProvider({
    id: "dashboard-workbench.projects",
    kind: "project",
    list: (query) => {
      const normalizedQuery = query.trim().toLowerCase();
      const deletion = getLocalProjectDeletion();
      const projects = createDashboardProjects().filter((project) => {
        if (deletion.hidden(project.id)) return false;
        if (!normalizedQuery) return true;
        return (
          project.name.toLowerCase().includes(normalizedQuery) ||
          (project.folderPath ?? "").toLowerCase().includes(normalizedQuery)
        );
      });

      return projects.map((project) => ({
        resource: project.resource,
        description: project.folderPath ?? undefined,
        group: "Projects",
        activate: () =>
          ctx.commands.executeCommand(dashboardCommandIds.selectProject, {
            project: { id: project.id, name: project.name },
          } satisfies SelectProjectInput),
      }));
    },
  });
};

const projectPickerPageContext = (id: string, teamAccountId?: string) => ({
  page: { kind: "page" as const, extensionId: "pstdio", id },
  params: typeof teamAccountId === "string" ? { teamAccountId } : undefined,
});

const registerProjectCommands = (
  ctx: WorkbenchModuleContext,
  selectedProjectContext: DashboardProjectSelectionContext,
  persistence: DashboardProjectSelectionPersistence | undefined,
  projectTabs: DesktopProjectTabs | undefined,
  openCloudChoice: ReturnType<typeof registerCloudProjectChoice>,
) => {
  ctx.commands.registerCommand<SelectProjectInput, undefined | false>(
    {
      id: dashboardCommandIds.selectProject,
      label: "Select project",
      category: "Projects",
      icon: standardResourceIcons.project,
    },
    {
      async execute(selection) {
        if (selection.project?.id && getLocalProjectDeletion().hidden(selection.project.id)) return false;
        if (
          selection.project?.id &&
          (await openCloudChoice(selection.project.id, selection.cloudCopyChoice, selection.project.name))
        )
          return;
        if (projectTabs) {
          if (!ctx.activation.isActive()) return false;
          selectProjectTab(ctx, projectTabs, selection);
        } else {
          selectProject(ctx, selectedProjectContext, persistence, selection);
        }
      },
    },
  );
  ctx.commands.registerCommand(
    {
      id: dashboardCommandIds.clearSelectedProject,
      label: "Clear selected project",
      category: "Projects",
      icon: standardResourceIcons.project,
    },
    {
      execute: () => {
        if (!projectTabs) return clearSelectedProject(ctx, selectedProjectContext, persistence);
        closeProjectSelectionOverlays(ctx);
        projectTabs.clear();
      },
    },
  );
  ctx.commands.registerCommand(
    {
      id: dashboardCommandIds.openProjects,
      label: "Switch project",
      category: "Projects",
      icon: standardResourceIcons.project,
    },
    {
      execute: (args?: { teamAccountId?: string }) => {
        const pageContext = projectPickerPageContext(dashboardWidgetIds.projectPicker, args?.teamAccountId);
        if (!getDashboardSelectedProjectId(ctx)) {
          ctx.pageLocations.clearProject();
          ctx.modes.setActiveMode("project-selection");
          const picker = ctx.layout
            .listPanelInstances("overlay")
            .find((panel) => panel.viewId === dashboardWidgetIds.projectPicker && !panel.closable);
          if (picker) ctx.layout.updatePanel(picker.instanceId, { pageContext });
          return undefined;
        }

        return ctx.overlays.openOverlay(dashboardWidgetIds.projectPicker, { title: "Projects", pageContext });
      },
    },
  );
  ctx.commands.registerCommand(
    { id: dashboardCommandIds.createProject, label: "Create project", category: "Projects", icon: "Plus" },
    {
      execute: (args?: { teamAccountId?: string }) =>
        ctx.overlays.openOverlay(dashboardWidgetIds.createProject, {
          title: "Create project",
          ...(typeof args?.teamAccountId === "string" && {
            pageContext: {
              page: { kind: "page", extensionId: "pstdio", id: dashboardWidgetIds.createProject },
              params: { teamAccountId: args.teamAccountId },
            },
          }),
        }),
    },
  );
  ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
    commandId: dashboardCommandIds.openProjects,
    order: 5,
  });
  ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
    commandId: dashboardCommandIds.createProject,
    order: 6,
  });
};

export const createProjectsModule = (input: CreateProjectsModuleInput = {}) =>
  ({
    id: "dashboard.projects",
    activate(ctx) {
      const selectedProjectContext = { context: ctx.context.createScope("dashboard.selectedProject") };
      const startedWithProject = Boolean(
        input.initialProjectId ?? input.projectSelectionPersistence?.getSelectedProjectId(),
      );

      registerProjectWidgets(ctx, input);
      const setupRequests = getProjectSetupRequests();
      registerProjectSetupCommand(ctx, setupRequests);
      registerProjectFolder(ctx);
      registerProjectSelectionMode(ctx);
      registerProjects(ctx);
      const openCloudChoice = registerCloudProjectChoice(ctx);
      registerProjectCommands(
        ctx,
        selectedProjectContext,
        input.projectSelectionPersistence,
        input.projectTabs,
        openCloudChoice,
      );
      const projectOpening = registerProjectOpening(ctx, setupRequests, (id) =>
        openCloudChoice(id, undefined, undefined, { chooseFolder: true }),
      );
      const initialProjectSelection = registerInitialProjectSelection(
        ctx,
        selectedProjectContext,
        input.projectSelectionPersistence,
        input.initialProjectId,
        (id) => {
          void openCloudChoice(id);
        },
      );
      const singleProjectSelection =
        startedWithProject || input.projectTabs
          ? undefined
          : registerSingleProjectSelectionSync(ctx, selectedProjectContext, input.projectSelectionPersistence);
      // Desktop project tabs release a deleted project's workbench themselves.
      const selectedProjectDeletionSync = input.projectTabs
        ? undefined
        : registerSelectedProjectDeletionSync(ctx, selectedProjectContext, input.projectSelectionPersistence);

      return [
        projectOpening,
        registerProjectCloudStatus(ctx),
        ...(initialProjectSelection ? [initialProjectSelection] : []),
        ...(singleProjectSelection ? [singleProjectSelection] : []),
        ...(selectedProjectDeletionSync ? [selectedProjectDeletionSync] : []),
      ];
    },
  }) satisfies WorkbenchModuleContribution;
