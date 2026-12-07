import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";
import { createWorkbenchSettingsModule, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "./settings-module";

const SettingsOverlayStory = () => {
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const settings = workbench.registerModule(createWorkbenchSettingsModule());
    const general = workbench.registerModule({
      id: "preview.settings.general",
      activate(ctx) {
        ctx.views.registerView({
          id: "preview.settings.general.view",
          title: "General",
          body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>General settings</p> },
        });
        ctx.settings.registerSection({ id: "workbench", title: "Workbench", order: 10 });
        ctx.settings.registerPanel({
          id: "preview.general",
          title: "General",
          kind: "view",
          order: 10,
          section: "workbench",
          scope: "global",
          viewId: "preview.settings.general.view",
        });
        ctx.views.registerView({
          id: "preview.settings.appearance.view",
          title: "Appearance",
          body: {
            kind: "react",
            render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Appearance settings</p>,
          },
        });
        ctx.settings.registerPanel({
          id: "preview.appearance",
          title: "Appearance",
          kind: "view",
          order: 20,
          section: "workbench",
          scope: "global",
          viewId: "preview.settings.appearance.view",
        });
      },
    });
    void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID);
    return () => {
      general.dispose();
      settings.dispose();
    };
  }, [workbench]);
  return <Workbench workbench={workbench} />;
};
const meta = {
  title: "UI V1/Product/Workbench/Settings/Settings overlay",
  component: SettingsOverlayStory,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <div style={{ height: "100vh" }}>
          <Story />
        </div>
      </WorkbenchThemeProvider>
    ),
  ],
  description: "The settings dialog uses the shared dialog close position beside its title.",
  fullscreen: true,
} satisfies CanvasMeta<typeof SettingsOverlayStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const CenteredClose: Story = {
  id: "pstdio-workbench-reference-core-api-settings-overlay--centered-close",
};
export const NavigationRetention: Story = {
  id: "pstdio-workbench-reference-core-api-settings-overlay--navigation-retention",
};
