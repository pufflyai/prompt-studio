import type { ThemePreference } from "@pstdio/ui";
import type { ReactNode } from "react";
import type { WorkbenchCore } from "../model";
import { useWorkbenchThemePreferences } from "../shell/theme/use-workbench-theme-preferences";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { Workbench } from "../shell/workbench/workbench";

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
      <div style={{ height: "100dvh", minHeight: 0, minWidth: 0, overflow: "hidden", width: "100%" }}>
        <Workbench workbench={workbench} sidePanelBubbleIcon={sidePanelBubbleIcon} />
      </div>
    </WorkbenchThemeProvider>
  );
};
