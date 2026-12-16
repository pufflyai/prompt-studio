import { Box, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { workbenchSlots } from "@pstdio/sdk/extensions";
import { useEffect, useState } from "react";
import { registerWorkbenchExtensionContributions } from "../../../extension-host/host/workbench-extension-host";
import { createWorkbench } from "../../../model/index";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "../../../shell/settings/settings-module";
import { WorkbenchIcon } from "../../../shell/shared/icon";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../../shell/workbench/workbench";

const metadata: WorkbenchExtensionMetadata = {
  extensions: [
    { id: "example.device-tools", name: "device-tools", displayName: "Device Tools", sourcePath: "/device-tools" },
  ],
  views: [
    {
      id: "example.device-tools.view.settings",
      localId: "settings",
      extensionId: "example.device-tools",
      title: "Device Tools",
      body: {
        kind: "webview",
        webview: {
          entry: { kind: "package-asset", path: "./settings.tsx", baseUrl: "file:///device-tools/" },
          runtimeUrl: "/runtime.html",
          moduleUrl: "/settings.js",
        },
      },
    },
  ],
  settingsPanels: [
    {
      id: "example.device-tools.settings-panel.settings",
      extensionId: "example.device-tools",
      view: { extensionId: "example.device-tools", kind: "view", id: "settings" },
      slot: workbenchSlots.globalSettings,
    },
  ],
  commands: [],
  menuContributions: [],
  commandPaletteContributions: [],
  modes: [],
  pages: [],
  placements: [],
  resourceKinds: [],
  navigationItems: [],
  navigationTrees: [],
  statusBarItems: [],
  viewMenus: [],
  diagnostics: [],
};
const planner = "example.planner";
metadata.extensions.push({ id: planner, name: "planner", displayName: "Project Planner", sourcePath: "/planner" });
for (const [id, title] of [
  ["workflow", "Workflow & automation"],
  ["statuses", "Ticket status"],
  ["tags", "Ticket tags"],
] as const) {
  metadata.views.push({ ...metadata.views[0], id: `${planner}.view.${id}`, localId: id, extensionId: planner, title });
  metadata.settingsPanels.push({
    id: `${planner}.settings-panel.${id}`,
    extensionId: planner,
    view: { extensionId: planner, kind: "view", id },
    slot: workbenchSlots.projectSettings,
  });
}
const AppWideSettings = (props: { projectId: string }) => {
  const { projectId } = props;
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const settings = workbench.registerModule(
      createWorkbenchSettingsModule({
        resolveScopeId: () => projectId,
        renderExtensionIcon: (id, size) => (
          <WorkbenchIcon name={id === planner ? "kanban" : "laptop"} size={size === "xs" ? 14 : "1em"} />
        ),
      }),
    );
    const extension = registerWorkbenchExtensionContributions({
      workbench,
      metadata,
      projectId,
      executeCommand: () => undefined,
      renderWebview: ({ instance }) => (
        <Stack p="lg" gap="sm">
          <Text textStyle="paragraph/S/regular">
            {workbench.settings.getPanel(instance.panelId)?.scope === "global"
              ? "These settings apply in every project on this device."
              : "These settings apply to this project."}
          </Text>
        </Stack>
      ),
    });
    void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID);
    return () => {
      extension.dispose();
      settings.dispose();
    };
  }, [workbench, projectId]);
  return <Workbench workbench={workbench} />;
};
const meta = {
  title: "Product/Workbench/Settings/App-wide extension settings",
  component: AppWideSettings,
  args: { projectId: "first-project" },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box h="100vh">
          <Story />
        </Box>
      </WorkbenchThemeProvider>
    ),
  ],
  fullscreen: true,
} satisfies CanvasMeta<typeof AppWideSettings>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const FirstProject: Story = {
  id: "pstdio-workbench-reference-core-api-app-wide-extension-settings--first-project",
};
export const SecondProject: Story = {
  id: "pstdio-workbench-reference-core-api-app-wide-extension-settings--second-project",
  ...FirstProject,
  args: { projectId: "second-project" },
};
