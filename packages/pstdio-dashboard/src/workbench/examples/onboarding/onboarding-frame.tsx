import { useState } from "react";
import type { WorkbenchCore } from "../../model";
import { useWorkbenchThemePreferences } from "../../shell/theme/use-workbench-theme-preferences";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

interface OnboardingFrameProps {
  createWorkbench: () => WorkbenchCore;
}

export const OnboardingFrame = (props: OnboardingFrameProps) => {
  const { createWorkbench } = props;
  const [workbench] = useState(createWorkbench);
  const themePreferences = useWorkbenchThemePreferences(workbench);

  return (
    <WorkbenchThemeProvider themePreferences={themePreferences}>
      <div
        style={{
          height: "520px",
          minHeight: "360px",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          overflow: "hidden",
        }}
      >
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
