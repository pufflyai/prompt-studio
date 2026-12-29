import { Header, WindowTitleBar } from "@pstdio/ui";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import type { WorkbenchCore } from "@/workbench/public/index";
import {
  useWorkbenchStore,
  WorkbenchAppHeaderSlot,
  WorkbenchFullscreenToggle,
  WorkbenchPanelToggles,
} from "@/workbench/public/react";
import { ProjectHeader } from "./project-header";

interface AppHeaderProps {
  workbench: WorkbenchCore;
  platform?: string;
  onOpenWindow?: (projectId: string) => Promise<void>;
  onCloseProject?: (projectId: string) => void;
}

export const AppHeader = (props: AppHeaderProps) => {
  const { workbench, platform, onOpenWindow, onCloseProject } = props;
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const selected = useWorkbenchStore(
    workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  const project =
    typeof selected === "string" ? (
      <ProjectHeader
        workbench={workbench}
        onOpenWindow={onOpenWindow && (() => onOpenWindow(selected))}
        onCloseProject={onCloseProject && (() => onCloseProject(selected))}
      />
    ) : undefined;
  const location = <WorkbenchAppHeaderSlot workbench={workbench} root={project} />;
  const actions = project && (
    <>
      {!fullscreen && <WorkbenchPanelToggles workbench={workbench} />}
      <WorkbenchFullscreenToggle workbench={workbench} />
    </>
  );
  if (platform)
    return (
      <WindowTitleBar platform={platform} actions={actions}>
        {location}
      </WindowTitleBar>
    );
  return (
    <Header aria-label="App header" bg="bg" color="fg" px="compact">
      {location}
      {actions}
    </Header>
  );
};
