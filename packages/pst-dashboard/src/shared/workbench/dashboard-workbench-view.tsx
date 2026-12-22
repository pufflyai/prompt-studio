import type { ReactNode } from "react";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import type { WorkbenchCore } from "@/workbench/public/index";
import { Workbench } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DashboardHostPreferences } from "./dashboard-host-preferences";

interface DashboardWorkbenchViewProps {
  workbench: WorkbenchCore;
  storage: WorkbenchStorageLike | undefined;
  titleBar?: ReactNode;
  panelControlsPlacement: "host" | "nav";
}

export const DashboardWorkbenchView = (props: DashboardWorkbenchViewProps) => {
  const { workbench, storage, titleBar, panelControlsPlacement } = props;
  return (
    <Workbench
      panelControlsPlacement={panelControlsPlacement}
      keepTitleBarInFullscreen={panelControlsPlacement === "host"}
      workbench={workbench}
      themeStorage={storage}
      titleBar={
        <>
          <DashboardHostPreferences workbench={workbench} />
          {titleBar}
        </>
      }
      renderParamField={createDashboardParamFieldRenderer(workbench)}
    />
  );
};
