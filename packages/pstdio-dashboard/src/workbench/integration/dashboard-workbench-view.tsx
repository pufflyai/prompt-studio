import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import type { ReactNode } from "react";
import { openDashboardSidePanel } from "@/modules/sessions/bubble/open-side-panel";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import type { WorkbenchCore } from "../model";
import type { WorkbenchStorageLike } from "../persistence/local-storage-persistence";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { Workbench } from "../shell/workbench/workbench";
import { DashboardHostPreferences } from "./dashboard-host-preferences";

interface DashboardWorkbenchViewProps {
  workbench: WorkbenchCore;
  storage: WorkbenchStorageLike | undefined;
  titleBar?: ReactNode;
  panelControlsPlacement: "host" | "nav";
}

export const DashboardWorkbenchView = (props: DashboardWorkbenchViewProps) => {
  const { workbench, storage, titleBar, panelControlsPlacement } = props;
  const sessionsAvailable = useWorkbenchStore(workbench.views.store, (state) =>
    Boolean(state.views[contributionRefId(sessionBrowser.views.conversation)]),
  );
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
      sidePanelBubbleIcon={<WorkbenchIcon name="message-circle" size={20} />}
      onOpenSidePanel={sessionsAvailable ? () => openDashboardSidePanel(workbench) : undefined}
    />
  );
};
