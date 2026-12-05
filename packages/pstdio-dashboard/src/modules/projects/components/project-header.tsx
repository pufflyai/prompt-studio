import { Tooltip } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { ChevronsUpDown } from "lucide-react";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { WorkbenchCore } from "../../../workbench/model";
import { ProjectCrumb } from "./project-crumb";

export const ProjectHeader = ({ workbench }: { workbench: WorkbenchCore }) => {
  return (
    <div className="workbench-project-picker">
      <ProjectCrumb workbench={workbench} />
      <Tooltip content="Switch project">
        <Button
          className="workbench-panel-toggle pstdio-action-quiet"
          aria-label="Switch project"
          onClick={() => {
            void workbench.commands.executeCommand(dashboardCommandIds.openProjects);
          }}
        >
          <ChevronsUpDown size={14} />
        </Button>
      </Tooltip>
    </div>
  );
};
