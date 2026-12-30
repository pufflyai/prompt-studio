import { HStack, IconButton } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { WorkbenchCore } from "@/workbench/public/index";
import { ProjectCrumb, projectButtonInteraction } from "./project-crumb";

interface ProjectHeaderProps {
  workbench: WorkbenchCore;
  onOpenWindow?: () => Promise<void>;
  onCloseProject?: () => void;
}

export const ProjectHeader = (props: ProjectHeaderProps) => {
  const { workbench } = props;
  const { t: translate } = useTranslation("workbench");
  return (
    <HStack gap="2xs" flexShrink={0} minW="0">
      <ProjectCrumb {...props} />
      <Tooltip content={translate("switchProject")}>
        <IconButton
          variant="ghost"
          size="xs"
          flexShrink={0}
          aria-label={translate("switchProject")}
          onClick={() => {
            void workbench.commands.executeCommand(dashboardCommandIds.openProjects);
          }}
          {...projectButtonInteraction}
        >
          <ChevronsUpDown size={14} />
        </IconButton>
      </Tooltip>
    </HStack>
  );
};
