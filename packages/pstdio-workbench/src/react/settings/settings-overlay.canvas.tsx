import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "pstdio-dashboard/workbench-source/shell/settings/settings-module.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { Workbench } from "pstdio-dashboard/workbench-source/shell/workbench/workbench.tsx";
import { useEffect, useState } from "react";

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
          body: { kind: "react", render: () => <Text p="md">General settings</Text> },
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
          body: { kind: "react", render: () => <Text p="md">Appearance settings</Text> },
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
  title: "Product/Workbench/Settings/Settings overlay",
  component: SettingsOverlayStory,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box height="100vh">
          <Story />
        </Box>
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
