import { type ReactNode, useEffect, useState } from "react";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import {
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import type { WorkbenchCore } from "@/workbench/public/index";
import { Workbench, WorkbenchNavigationControls } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DashboardHostPreferences } from "./dashboard-host-preferences";

interface DashboardWorkbenchViewProps {
  workbench: WorkbenchCore;
  storage: WorkbenchStorageLike | undefined;
  prioritizeResource?: boolean;
  titleBar?: ReactNode;
  panelControlsPlacement: "host" | "nav";
}

// A saved resource can be resolved as soon as the local catalog arrives.
// Coalesce an empty first layout with that update, but always show the full
// shell if the catalog stalls. A late reply must never hide mounted panels.
export const useInitialCatalog = (workbench: WorkbenchCore, requested: boolean) => {
  const [stage, setStage] = useState<"shell" | "loading" | "resource">(() => {
    if (!requested) return "shell";
    return getDashboardExtensionsRegisteredProjectId(workbench) ? "resource" : "loading";
  });
  useEffect(() => {
    if (stage !== "loading") return;
    const ready = () => {
      if (getDashboardExtensionsRegisteredProjectId(workbench)) setStage("resource");
    };
    const stop = subscribeDashboardExtensionsRegisteredProject(workbench, ready);
    const timer = setTimeout(() => setStage("shell"), 100);
    ready();
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [stage, workbench]);
  return stage;
};

export const DashboardWorkbenchView = (props: DashboardWorkbenchViewProps) => {
  const { workbench, storage, titleBar, panelControlsPlacement } = props;
  const stage = useInitialCatalog(workbench, Boolean(props.prioritizeResource));
  if (stage === "loading") return <WorkbenchNavigationControls workbench={workbench} loading />;
  return (
    <Workbench
      prioritizeResource={stage === "resource"}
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
