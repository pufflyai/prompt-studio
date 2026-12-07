import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import type { WorkbenchCore } from "../../../workbench/model";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";
import { FullscreenControls as WorkbenchFullscreenToggle } from "../../../workbench/shell/workbench/fullscreen-controls";
import { WorkbenchPanelToggles } from "../../../workbench/shell/workbench/workbench-panel-toggles";
import { ProjectHeader } from "./project-header";

/** App-wide controls use the same host slot as the desktop's project title bar. */
export const BrowserAppHeader = ({ workbench }: { workbench: WorkbenchCore }) => {
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const selected = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  return (
    // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: This header is the app banner even when mounted inside the workbench section.
    <header role="banner" aria-label="App header" className="workbench-app-header">
      <div style={{ flex: "1", minWidth: 0, display: fullscreen ? "none" : undefined }}>
        {typeof selected === "string" ? <ProjectHeader workbench={workbench} /> : null}
      </div>
      {fullscreen ? <div style={{ flex: "1" }} /> : null}
      {typeof selected === "string" ? (
        <>
          {!fullscreen && <WorkbenchPanelToggles workbench={workbench} />}
          <WorkbenchFullscreenToggle workbench={workbench} />
        </>
      ) : null}
    </header>
  );
};
