import { Button, HStack, Text } from "@chakra-ui/react";
import { ResourceContextMenu, WindowTitleBar } from "@pstdio/ui";
import { useState } from "react";
import { ProjectHeader } from "@/modules/projects/components/project-header";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbench } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";

export default { title: "Proposals/PS-1732 Desktop project header", fullscreen: true };

export const ProjectWindow = () => {
  const [workbench] = useState(() => {
    const model = createWorkbench();
    selectDashboardProject(model, { id: "demo", name: "Lab" });
    return model;
  });
  const [opened, setOpened] = useState(false);
  return (
    <WorkbenchThemeProvider>
      <WindowTitleBar platform="darwin">
        <ResourceContextMenu actions={[{ key: "open", label: "Open in new window", onClick: () => setOpened(true) }]}>
          <HStack>
            <ProjectHeader workbench={workbench} />
          </HStack>
        </ResourceContextMenu>
        <Text color="fg.muted">/</Text>
        <Button size="xs" variant="ghost" cursor="grab">
          Notes
        </Button>
      </WindowTitleBar>
      {opened && <Text>Lab opened in another window</Text>}
    </WorkbenchThemeProvider>
  );
};
