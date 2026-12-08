import { Box, Button, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "pstdio-dashboard/workbench-source/shell/settings/settings-module.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { Workbench } from "pstdio-dashboard/workbench-source/shell/workbench/workbench.tsx";
import { useEffect, useState } from "react";

const registerFixture = (workbench: ReturnType<typeof createWorkbench>) => {
  const collections = { skills: Promise.withResolvers<string[]>(), templates: Promise.withResolvers<string[]>() };
  const contributions = workbench.registerModule({
    id: "preview.progressive-settings",
    activate(ctx) {
      ctx.views.registerView({
        id: "settings-content",
        title: "Settings content",
        body: {
          kind: "react",
          render: () => (
            <Stack p="md" gap="md">
              <Text>General settings</Text>
              <Button onClick={() => collections.templates.resolve(["Ticket template"])}>Load templates</Button>
              <Button onClick={() => collections.skills.resolve(["Review skill"])}>Load skills</Button>
              <Button
                onClick={() => {
                  collections.skills = Promise.withResolvers<string[]>();
                  collections.templates = Promise.withResolvers<string[]>();
                  ctx.settings.refresh();
                }}
              >
                Refresh collections
              </Button>
            </Stack>
          ),
        },
      });
      ctx.settings.registerSection({ id: "general", title: "Workbench" });
      ctx.settings.registerPanel({
        id: "general",
        title: "General",
        kind: "view",
        section: "general",
        viewId: "settings-content",
        order: 0,
      });
      for (const [id, title] of [
        ["skills", "Skills"],
        ["templates", "Templates"],
      ] as const) {
        ctx.settings.registerPanel<string>({
          id,
          title,
          kind: "collection",
          section: "general",
          viewId: "settings-content",
          order: 10,
          items: () => collections[id].promise,
          itemId: (item) => item,
          itemLabel: (item) => item,
        });
      }
    },
  });
  const settings = workbench.registerModule(createWorkbenchSettingsModule({ resolveScopeId: () => "preview" }));
  return () => {
    settings.dispose();
    contributions.dispose();
  };
};
const ProgressiveSettings = () => {
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const dispose = registerFixture(workbench);
    void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID);
    return dispose;
  }, [workbench]);
  return <Workbench workbench={workbench} />;
};
const meta = {
  title: "Product/Workbench/Settings/Settings progressive loading",
  component: ProgressiveSettings,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box height="100vh">
          <Story />
        </Box>
      </WorkbenchThemeProvider>
    ),
  ],
  fullscreen: true,
} satisfies CanvasMeta<typeof ProgressiveSettings>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const IndependentCollections: Story = {
  id: "pstdio-workbench-reference-core-api-settings-progressive-loading--independent-collections",
};
