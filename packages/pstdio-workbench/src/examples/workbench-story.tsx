import { Box } from "@chakra-ui/react";
import type { ThemePreference } from "@pstdio/ui";
import type { WorkbenchCore } from "pstdio-dashboard/workbench-source/model/index.ts";
import {
  useWorkbenchThemePreferences,
  Workbench,
  WorkbenchThemeProvider,
} from "pstdio-dashboard/workbench-source/public/react.ts";
import type { ReactNode } from "react";

export interface WorkbenchStoryProps {
  initialThemePreference?: ThemePreference;
  workbench: WorkbenchCore;
  sidePanelBubbleIcon?: ReactNode;
}

// Mounts the workbench inside host story chrome. The theme provider is fed from
// `workbench.themes` so themes contributed by the workbench restyle the frame too.
export const WorkbenchStory = (props: WorkbenchStoryProps) => {
  const { initialThemePreference, workbench, sidePanelBubbleIcon } = props;
  const themePreferences = useWorkbenchThemePreferences(workbench);

  return (
    <WorkbenchThemeProvider initialThemePreference={initialThemePreference} themePreferences={themePreferences}>
      <Box h="100dvh" minH="0" minW="0" overflow="hidden" w="full">
        <Workbench workbench={workbench} sidePanelBubbleIcon={sidePanelBubbleIcon} />
      </Box>
    </WorkbenchThemeProvider>
  );
};
