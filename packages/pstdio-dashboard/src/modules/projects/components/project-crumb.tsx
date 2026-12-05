import { Avatar, Button, HStack, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import {
  dashboardSelectedProjectIdContextKey,
  dashboardSelectedProjectNameContextKey,
} from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import type { WorkbenchCore } from "../../../workbench/model";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";
import { findDashboardProject } from "../data/project-data";

export const projectButtonInteraction = {
  _hover: { bg: "bg.menu-item.hover" },
  _active: { bg: "bg.menu-item.selected" },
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
}

// The project breadcrumb returns the Sidenav to the project's navigation root.
export const ProjectCrumb = (props: ProjectCrumbProps) => {
  const { workbench } = props;
  const projectName = useDashboardProjectName(workbench);

  return (
    <Tooltip content="Go to project navigation">
      <Button
        px="xs"
        variant="ghost"
        size="xs"
        maxW="2xs"
        minW="0"
        justifyContent="flex-start"
        onClick={() => {
          workbench.pages.setNavigationLocation(null);
        }}
        {...projectButtonInteraction}
      >
        <HStack gap="xs" minW="0">
          <Avatar.Root size="2xs">
            <Avatar.Fallback name={projectName} background="bg.muted" color="fg.muted" />
          </Avatar.Root>
          <Text textStyle="label/S/medium" truncate>
            {projectName}
          </Text>
        </HStack>
      </Button>
    </Tooltip>
  );
};
