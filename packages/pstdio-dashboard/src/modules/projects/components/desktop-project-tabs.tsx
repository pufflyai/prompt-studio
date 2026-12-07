import { Tooltip, WindowTabs, WindowTitleBar } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { AppWindow, Folder, Plus } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import { runUserAction, type WorkbenchCore } from "../../../workbench/model";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";
import { FullscreenControls as WorkbenchFullscreenToggle } from "../../../workbench/shell/workbench/fullscreen-controls";
import { WorkbenchPanelToggles } from "../../../workbench/shell/workbench/workbench-panel-toggles";
import { findDashboardProjectRow } from "../data/project-data";
import type { DesktopProjectTabsController } from "../desktop-project-tabs-controller";

interface DesktopProjectTabsProps {
  workbench: WorkbenchCore;
  controller: DesktopProjectTabsController;
  platform: string;
  onOpenWindow?: (projectId: string) => Promise<void>;
}

const resolveProjectTabs = (projectIds: readonly string[], _dataVersion: unknown) =>
  projectIds.flatMap((id) => {
    const project = findDashboardProjectRow(id);
    return project
      ? [
          {
            id,
            label: typeof project.name === "string" && project.name ? project.name : "Project",
            icon: <Folder aria-hidden="true" />,
          },
        ]
      : [];
  });

export const openProjectTabSettings = async (controller: DesktopProjectTabsController, projectId: string) => {
  controller.select(projectId);
  const workbench = controller.getActiveWorkbench();
  if (!workbench || workbench.context.get(dashboardSelectedProjectIdContextKey) !== projectId) return;
  const panel = workbench.settings.listPanels().find((panel) => panel.scope === "project" && !panel.parentPanelId);
  await workbench.commands.executeCommand("workbench.settings.open", { panelId: panel?.id });
};

export const DesktopProjectTabs = (props: DesktopProjectTabsProps) => {
  const { workbench, controller, platform, onOpenWindow } = props;
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const projectIds = useSyncExternalStore(controller.subscribe, controller.getProjectIds, controller.getProjectIds);
  useProjectNameOperations();
  const dataVersion = useCollectionSelection({ tables: ["projects"], rowIds: projectIds });
  const selected = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  const tabs = resolveProjectTabs(projectIds, dataVersion).map((tab) => ({
    ...tab,
    closable: tab.id === selected,
    contextActions: [
      ...(onOpenWindow
        ? [
            {
              key: "open-new-window",
              label: "Open in new window",
              icon: <AppWindow aria-hidden="true" />,
              onClick: () =>
                runUserAction(workbench, "Move project to new window", () =>
                  controller.moveToWindow(tab.id, onOpenWindow),
                ),
            },
          ]
        : []),
      {
        key: "project-settings",
        label: "Project settings",
        onClick: async () => {
          try {
            await openProjectTabSettings(controller, tab.id);
          } catch (error) {
            (controller.getActiveWorkbench() ?? workbench).notifications.captureActionError("Open project settings")(
              error,
            );
          }
        },
      },
    ],
  }));
  // Clicking the tab of the project the user is already in leaves the open Sidenav level instead.
  const selectTab = (id: string) => {
    if (id === selected) workbench.pages.setNavigationLocation(null);
    else controller.select(id);
  };
  if (typeof selected !== "string") return <WindowTitleBar platform={platform} />;

  return (
    <WindowTitleBar
      platform={platform}
      actions={
        <>
          {!fullscreen && <WorkbenchPanelToggles workbench={workbench} />}
          <WorkbenchFullscreenToggle workbench={workbench} />
        </>
      }
    >
      <div style={{ display: fullscreen ? "none" : "contents" }}>
        <WindowTabs
          tabs={tabs}
          selectedId={selected}
          aria-label="Project tabs"
          onSelect={selectTab}
          onClose={(id) => controller.close(id)}
          onReorder={(id, targetId) => controller.reorder(id, targetId)}
        />
        <Tooltip content="Open / create project" positioning={{ placement: "bottom" }}>
          <SdkButton
            aria-label="Open / create project"
            data-variant="ghost"
            data-size="xs"
            onClick={() => void workbench.commands.executeCommand(dashboardCommandIds.openProjects)}
          >
            <Plus />
          </SdkButton>
        </Tooltip>
      </div>
    </WindowTitleBar>
  );
};
