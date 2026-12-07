import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench } from "../../../workbench/model";
import { createWorkbenchSettingsModule } from "../../../workbench/shell/settings/settings-module";
import { createWorkbenchTerminalModule } from "../../../workbench/shell/terminal/terminal-module";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { Workbench } from "../../../workbench/shell/workbench/workbench";
import { ProjectStoryFixture } from "../data/project-story-fixture";
import { DesktopProjectTabsController } from "../desktop-project-tabs-controller";
import { createProjectsModule } from "../module";
import { BrowserAppHeader } from "./browser-app-header";
import { DesktopProjectTabs } from "./desktop-project-tabs";

const ProjectSelectionStory = (props: { platform?: string }) => {
  const { platform } = props;
  const [controller] = useState(() => new DesktopProjectTabsController([], async () => {}));
  const [workbench] = useState(() => {
    const workbench = createWorkbench();
    workbench.registerModule(createWorkbenchTerminalModule());
    workbench.registerModule(createProjectsModule({ projectTabs: platform ? controller : undefined }));
    workbench.registerModule(createWorkbenchSettingsModule());
    workbench.views.registerView({
      id: "settings.general",
      title: "General",
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>General settings</p> },
    });
    workbench.settings.registerPanel({
      id: "general",
      title: "General",
      kind: "view",
      scope: "global",
      viewId: "settings.general",
    });
    workbench.views.registerView({
      id: "status.activity",
      title: "Background activity",
      body: { kind: "react", render: () => <p>Background activity</p> },
    });
    workbench.statusBar.registerItem({ id: "status.activity", viewId: "status.activity", slot: "trailing" });
    workbench.modes.setActiveMode("project-selection");
    return workbench;
  });
  return (
    <ProjectStoryFixture>
      <WorkbenchThemeProvider>
        <div style={{ height: "100dvh" }}>
          <Workbench
            workbench={workbench}
            panelControlsPlacement="host"
            titleBar={
              platform ? (
                <DesktopProjectTabs workbench={workbench} controller={controller} platform={platform} />
              ) : (
                <BrowserAppHeader workbench={workbench} />
              )
            }
          />
        </div>
      </WorkbenchThemeProvider>
    </ProjectStoryFixture>
  );
};
const meta = {
  title: "UI V1/Product/Projects/Project picker",
  component: ProjectSelectionStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof ProjectSelectionStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Browser: Story = {
  id: "dashboard-project-selection--browser",
};
export const Mac: Story = {
  id: "dashboard-project-selection--mac",
  args: { platform: "darwin" },
};
export const Windows: Story = {
  id: "dashboard-project-selection--windows",
  args: { platform: "win32" },
};
