import { Avatar, Box, Button, HStack, Text } from "@chakra-ui/react";
import { type ResourceContextAction, ResourceContextMenu, Tooltip } from "@pstdio/ui";
import { AppWindow } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import {
  dashboardSelectedProjectIdContextKey,
  dashboardSelectedProjectNameContextKey,
} from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import { runUserAction, type WorkbenchCore } from "@/workbench/public/index";
import { useWorkbenchStore } from "@/workbench/public/react";
import { findDashboardProject } from "../data/project-data";

// The menu highlight can be light (8-bit's yellow), so the crumb's text follows it.
const highlight = (state: "hover" | "selected") => ({
  bg: `bg.menu-item.${state}`,
  color: `fg.menu-item.${state}`,
  "--chakra-colors-fg": `var(--chakra-colors-fg-menu-item-${state})`,
  "--chakra-colors-fg-muted": `var(--chakra-colors-fg-menu-item-${state})`,
});

export const projectButtonInteraction = {
  _hover: highlight("hover"),
  _active: highlight("selected"),
};

const resolveProjectName = (projectId: unknown, projectName: unknown, _dataVersion: unknown) => {
  const project = typeof projectId === "string" ? findDashboardProject(projectId) : undefined;
  return project?.name ?? (typeof projectName === "string" ? projectName : "Projects");
};

export const useDashboardProjectName = (workbench: WorkbenchCore) => {
  const selectedProjectId = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  const selectedProjectName = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectNameContextKey],
  );
  useProjectNameOperations();
  const dashboardDataVersion = useCollectionSelection({
    tables: ["projects"],
    rowIds: typeof selectedProjectId === "string" ? [selectedProjectId] : [],
  });
  return resolveProjectName(selectedProjectId, selectedProjectName, dashboardDataVersion);
};

interface ProjectCrumbProps {
  workbench: WorkbenchCore;
  onOpenWindow?: () => Promise<void>;
  onCloseProject?: () => void;
}

export const openProjectSettings = (workbench: WorkbenchCore) => {
  const panel = workbench.settings.listPanels().find((panel) => panel.scope === "project" && !panel.parentPanelId);
  return workbench.commands.executeCommand("workbench.settings.open", { panelId: panel?.id });
};

// The project breadcrumb leaves an app mode and returns the Sidenav to the project's navigation root.
export const ProjectCrumb = (props: ProjectCrumbProps) => {
  const { workbench, onOpenWindow, onCloseProject } = props;
  const { t: translate } = useTranslation("workbench");
  const projectName = useDashboardProjectName(workbench);

  const actions: ResourceContextAction[] = [];
  if (onOpenWindow)
    actions.push({
      key: "open-new-window",
      label: translate("openInNewWindow"),
      icon: <AppWindow aria-hidden="true" />,
      onClick: () => runUserAction(workbench, translate("openInNewWindow"), onOpenWindow),
    });
  if (onOpenWindow || onCloseProject)
    actions.push({
      key: "project-settings",
      label: translate("projectSettings"),
      onClick: () => runUserAction(workbench, translate("openProjectSettings"), () => openProjectSettings(workbench)),
    });
  if (onCloseProject)
    actions.push({
      key: "close-project",
      label: translate("closeNamed", { name: projectName }),
      onClick: onCloseProject,
    });

  return (
    <ResourceContextMenu actions={actions}>
      <Box display="flex" minW="0">
        <Tooltip content="Go to project navigation">
          <Button
            aria-label={projectName}
            px="xs"
            variant="ghost"
            size="xs"
            maxW="2xs"
            minW="0"
            justifyContent="flex-start"
            onClick={() => workbench.pageLocations.navigateToProject()}
            {...projectButtonInteraction}
          >
            <HStack gap="xs" minW="0">
              <Avatar.Root size="2xs">
                <Avatar.Fallback name={projectName} background="bg.muted" color="fg.muted" />
              </Avatar.Root>
              <Text textStyle="label/S/regular" layerStyle="navigationLabel" truncate>
                {projectName}
              </Text>
            </HStack>
          </Button>
        </Tooltip>
      </Box>
    </ResourceContextMenu>
  );
};
