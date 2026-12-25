import { type ReactNode, useEffect, useState } from "react";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import {
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import type { WorkbenchCore } from "@/workbench/public/index";
import { Workbench } from "@/workbench/public/react";
import { createLocalStoragePageLocationPersistence, type WorkbenchStorageLike } from "@/workbench/public/storage";
import { DashboardHostPreferences } from "./dashboard-host-preferences";

interface DashboardWorkbenchViewProps {
  workbench: WorkbenchCore;
  storage: WorkbenchStorageLike | undefined;
  prioritizeResource?: boolean;
  restoreProjectId?: string;
  titleBar?: ReactNode;
  panelControlsPlacement: "host" | "nav";
}

export const hasSavedResource = (storage: WorkbenchStorageLike | undefined, projectId: string | undefined) => {
  if (!projectId || !storage) return false;
  const saved = createLocalStoragePageLocationPersistence({ namespace: dashboardWorkbenchStorageNamespace, storage });
  return Boolean(saved.load(projectId)?.location?.resource);
};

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
  const [prioritize] = useState(() => props.prioritizeResource ?? hasSavedResource(storage, props.restoreProjectId));
  const stage = useInitialCatalog(workbench, prioritize);
  return (
    <Workbench
      catalogPending={stage === "loading"}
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
