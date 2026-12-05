import { Tooltip } from "@pstdio/ui";
import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import { Button } from "@ui-sdk/react/button";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import {
  dashboardSelectedProjectIdContextKey,
  dashboardSelectedProjectNameContextKey,
} from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import type { WorkbenchCore } from "../../../workbench/model";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";
import { findDashboardProject } from "../data/project-data";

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
        className="workbench-project-crumb pstdio-action-quiet"
        onClick={() => {
          workbench.pages.setNavigationLocation(null);
        }}
      >
        <Avatar aria-hidden="true">
          <AvatarFallback>
            {projectName
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0])
              .join("")
              .toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <span>{projectName}</span>
      </Button>
    </Tooltip>
  );
};
