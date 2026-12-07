import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchStatusBar } from "../workbench/workbench-panels";

export default { title: "UI V1/Workbench/Feedback/Desktop update progress" };

export const DesktopUpdateProgress = () => {
  const [workbench] = useState(() => createWorkbench());
  const showNotice = (title: string, level: "info" | "error" = "info") => {
    workbench.notifications.show({ id: "desktop.update", title, level });
  };

  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", minHeight: "16rem" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton data-size="sm" onClick={() => showNotice("Checking for updates…")}>
            Check for updates
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => showNotice("Downloading update…")}>
            Start download
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => workbench.notifications.dismiss("desktop.update")}>
            Finish download
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => showNotice("Prompt Studio couldn't complete the update.", "error")}>
            Fail update
          </SdkButton>
        </div>
        <WorkbenchStatusBar workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
