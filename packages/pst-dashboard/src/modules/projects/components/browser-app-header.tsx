import { Header } from "@pstdio/ui";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import type { WorkbenchCore } from "@/workbench/public/index";
import {
  useWorkbenchStore,
  WorkbenchAppHeaderSlot,
  WorkbenchFullscreenToggle,
  WorkbenchPanelToggles,
} from "@/workbench/public/react";
import { ProjectHeader } from "./project-header";

/** The project starts the page's breadcrumb. App-wide controls use the same host slot as the desktop's project title bar. */
export const BrowserAppHeader = ({ workbench }: { workbench: WorkbenchCore }) => {
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const selected = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  return (
    <Header aria-label="App header" bg="bg" color="fg" px="compact">
      <WorkbenchAppHeaderSlot
        workbench={workbench}
        root={typeof selected === "string" ? <ProjectHeader workbench={workbench} /> : undefined}
      />
      {typeof selected === "string" ? (
        <>
          {!fullscreen && <WorkbenchPanelToggles workbench={workbench} />}
          <WorkbenchFullscreenToggle workbench={workbench} />
        </>
      ) : null}
    </Header>
  );
};
