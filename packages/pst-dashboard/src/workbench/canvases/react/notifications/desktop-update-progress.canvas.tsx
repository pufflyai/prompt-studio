import { Button, HStack, Stack } from "@chakra-ui/react";
import { useState } from "react";
import { createWorkbench } from "../../../model/index";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { WorkbenchStatusBar } from "../../../shell/workbench/workbench-panels";

export default { title: "Product/Workbench/Feedback/Desktop update progress" };

export const DesktopUpdateProgress = () => {
  const [workbench] = useState(() => createWorkbench());
  const showNotice = (title: string, level: "info" | "error" = "info") => {
    workbench.notifications.show({ id: "desktop.update", title, level });
  };

  return (
    <WorkbenchThemeProvider>
      <Stack gap="md" minH="16rem">
        <HStack>
          <Button size="sm" onClick={() => showNotice("Checking for updates…")}>
            Check for updates
          </Button>
          <Button size="sm" onClick={() => showNotice("Downloading update…")}>
            Start download
          </Button>
          <Button size="sm" onClick={() => workbench.notifications.dismiss("desktop.update")}>
            Finish download
          </Button>
          <Button size="sm" onClick={() => showNotice("Prompt Studio couldn't complete the update.", "error")}>
            Fail update
          </Button>
        </HStack>
        <WorkbenchStatusBar workbench={workbench} />
      </Stack>
    </WorkbenchThemeProvider>
  );
};
