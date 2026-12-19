import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench } from "../../../model/index";
import { Workbench, WorkbenchThemeProvider } from "../../../public/react";

interface MenuWorkbenchOptions {
  open?: readonly ("left" | "right")[];
  both?: boolean;
  menuMinPx?: number;
  tall?: boolean;
  embedded?: boolean;
  activity?: boolean;
}
const createMenuWorkbench = (options: MenuWorkbenchOptions) => {
  const page = { extensionId: "preview", kind: "page" as const, id: "menus" };
  const workbench = createWorkbench({ defaultPage: page });
  workbench.modes.registerMode({ id: "menus", activate: () => undefined });
  workbench.views.registerView({
    id: "document",
    title: "Document",
    body: { kind: "react", render: () => <Text p="md">Project notes</Text> },
  });
  for (const side of options.both ? (["left", "right"] as const) : (["right"] as const)) {
    workbench.views.registerView({
      id: side,
      title: options.activity ? "Activity" : `${side} inspector`,
      body: {
        kind: "react",
        render: () =>
          options.embedded ? (
            <Box h="full" display="flex" minH="0">
              <iframe title="Embedded controls" srcDoc="<button>Copy Link</button>" width="100%" height="100%" />
            </Box>
          ) : (
            <Box p="sm">
              {(options.tall ? Array.from({ length: 80 }, (_, line) => line) : [0]).map((line) => (
                <Text key={line}>Inspector details</Text>
              ))}
            </Box>
          ),
      },
    });
    workbench.viewMenus.registerViewMenu({
      id: side,
      ownerViewId: "document",
      viewId: side,
      side,
      purpose: options.activity ? "activity" : undefined,
      regionSize: options.menuMinPx ? { minPx: options.menuMinPx, maxPx: 320 } : undefined,
    });
  }
  workbench.pages.registerPage({
    id: "menus",
    ref: page,
    title: "Notes",
    path: "menus",
    modeId: "menus",
    slots: [],
    main: { kind: "view", view: { kind: "view", id: "document" }, cardinality: "one" },
  });
  workbench.pageLocations.switchProject("menu-stories");
  for (const side of options.open ?? []) {
    const menu = workbench.layout.getLayout().regions[`main-${side}-menu`].widgets[0];
    workbench.panelMenuState.setOpen(`panel-menu:${menu.widgetId}`, true);
  }
  return workbench;
};
interface PanelMenuStoryProps {
  width: number;
  menus: MenuWorkbenchOptions;
}
const PanelMenuStory = (props: PanelMenuStoryProps) => {
  const { width, menus } = props;
  // One workbench per mount, so a rerun of a play function starts from the story's initial menu state.
  const [workbench] = useState(() => createMenuWorkbench(menus));
  return (
    <WorkbenchThemeProvider>
      <Box data-testid="panel-menu-story-frame" w={width} h="100dvh">
        <Workbench workbench={workbench} />
      </Box>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "Product/Workbench/Panels/Panel menus",
  component: PanelMenuStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof PanelMenuStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ReopenAttached: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--reopen-attached",
  args: { width: 700, menus: {} },
};
export const FloatingWhenNarrow: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--floating-when-narrow",
  args: { width: 500, menus: { activity: true } },
};
export const FloatingEmbeddedContent: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--floating-embedded-content",
  args: { width: 500, menus: { embedded: true } },
};
export const FloatingTallContent: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--floating-tall-content",
  args: { width: 500, menus: { tall: true, activity: true } },
};
export const BothMenusAttached: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--both-menus-attached",
  description: "Reduce the width below 580 px, then widen the panel. Use the menu buttons to reopen each inspector.",
  controls: { width: { type: "number", min: 360, max: 1000, step: 20 } },
  args: { width: 700, menus: { both: true, open: ["left", "right"] } },
};
export const OneMenuFits: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--one-menu-fits",
  args: { width: 650, menus: { both: true, open: ["left", "right"], menuMinPx: 300 } },
};
export const FloatingPeekKeepsAttachedMenu: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--floating-peek-keeps-attached-menu",
  args: { width: 650, menus: { both: true, open: ["right"], menuMinPx: 300 } },
};
export const FloatingPeekKeepsOpenPreference: Story = {
  id: "pstdio-workbench-reference-core-api-panel-menus--floating-peek-keeps-open-preference",
  args: { width: 240, menus: { open: ["right"] } },
};
