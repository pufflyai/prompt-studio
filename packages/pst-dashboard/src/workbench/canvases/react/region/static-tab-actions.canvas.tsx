import { Box, Button, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ResourceActionMenu, WindowTitleBar } from "@pstdio/ui";
import { useId, useState } from "react";
import { createWorkbench } from "../../../model/index";
import { RegionTabMenu } from "../../../shell/region/region-tab-menu";
import { WorkbenchTabWindowContext } from "../../../shell/region/tab-window-context";
import { useTabContextMenu } from "../../../shell/region/use-tab-context-menu";
import { useWorkbenchStore } from "../../../shell/shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../../shell/workbench/workbench";

const StaticTabActions = ({ desktop = false, standalone = false }: { desktop?: boolean; standalone?: boolean }) => {
  const triggerId = useId();
  const { menu, show, onContextMenu } = useTabContextMenu(triggerId);
  const [created, setCreated] = useState(false);
  const [openedWindow, setOpenedWindow] = useState(false);
  const [workbench] = useState(() => {
    const instance = createWorkbench();
    instance.modes.registerMode({ id: "project", activate() {} });
    instance.views.registerView({
      id: "tool",
      title: "Tool",
      body: { kind: "react", render: () => <Text p="md">Tool content</Text> },
    });
    const page = { kind: "page", extensionId: "example", id: "tools" } as const;
    instance.modePlacements.registerPlacement({
      id: "tool",
      ref: { kind: "placement", extensionId: "example", id: "tool" },
      modeId: "project",
      region: "side",
      item: { kind: "view", view: { kind: "view", id: "tool" }, presence: "open" },
    });
    instance.pages.registerPage({
      id: "tools",
      ref: page,
      path: "tools",
      modeId: "project",
    });
    instance.pageLocations.setProject("example");
    instance.pageLocations.navigate({ kind: "page", page });
    return instance;
  });
  const placement = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.side.widgets[0]!);
  if (standalone) {
    return (
      <Box h="320px" w="560px">
        <Workbench
          workbench={workbench}
          titleBar={<WindowTitleBar platform="darwin">Tool</WindowTitleBar>}
          singleTab={{ region: "side", widgetId: placement.widgetId }}
        />
      </Box>
    );
  }
  return (
    <Stack>
      <Button id={triggerId} onClick={(event) => show(event.currentTarget)} onContextMenu={onContextMenu}>
        Tool actions
      </Button>
      <Text role="status">{openedWindow ? "Tool opened in a new window" : placement.tabRetention}</Text>
      <ResourceActionMenu actions={[{ key: "new", label: "New tool", onClick: () => setCreated(true) }]}>
        <Button>Add tool</Button>
      </ResourceActionMenu>
      {created ? <Text>Tool created</Text> : null}
      <WorkbenchTabWindowContext.Provider value={desktop ? async () => setOpenedWindow(true) : undefined}>
        <RegionTabMenu menu={menu} label="Tool" groups={[]} placement={placement} workbench={workbench} />
      </WorkbenchTabWindowContext.Provider>
    </Stack>
  );
};
const meta = {
  title: "Product/Workbench/Panels/Static tab actions",
  component: StaticTabActions,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof StaticTabActions>;
export default meta;
export const PinAndUnpin: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-static-tab-actions--pin-and-unpin",
};
export const AddAfterPin: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-static-tab-actions--add-after-pin",
};
export const Desktop: CanvasFrame<typeof meta> = {
  name: "Desktop tab window action",
  args: { desktop: true },
};
export const Standalone: CanvasFrame<typeof meta> = {
  name: "Desktop standalone tab window",
  args: { standalone: true },
};
