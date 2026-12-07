import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";

const createTablessWorkbench = (withMenu: boolean) => {
  const page = { extensionId: "preview", kind: "page" as const, id: "board" };
  const workbench = createWorkbench({ defaultPage: page });
  workbench.modes.registerMode({ id: "board", activate: () => undefined });
  workbench.views.registerView({
    id: "board",
    title: "Board",
    body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Board content</p> },
  });
  if (withMenu) {
    workbench.views.registerView({
      id: "properties",
      title: "Properties",
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-lg)" }}>Board properties</p> },
    });
    workbench.viewMenus.registerViewMenu({
      id: "properties",
      ownerViewId: "board",
      viewId: "properties",
      side: "right",
    });
  }
  workbench.pages.registerPage({
    id: "board",
    ref: page,
    title: "Board",
    path: "board",
    modeId: "board",
    slots: [],
    main: {
      kind: "view",
      presentation: "page",
      view: { kind: "view", id: "board" },
      cardinality: "one",
      tab: { getSnapshot: () => ({ label: "Current board" }) },
    },
  });
  workbench.pageLocations.switchProject("page-menu-header-stories");
  const menu = workbench.layout.getLayout().regions["main-right-menu"].widgets[0];
  if (menu) workbench.panelMenuState.setOpen(`panel-menu:${menu.widgetId}`, false);
  return workbench;
};
interface PageMenuHeaderStoryProps {
  withMenu: boolean;
}
const PageMenuHeaderStory = (props: PageMenuHeaderStoryProps) => {
  const { withMenu } = props;
  // One workbench per mount, so a rerun of a play function starts with the menu closed.
  const [workbench] = useState(() => createTablessWorkbench(withMenu));
  return (
    <WorkbenchThemeProvider>
      <div style={{ width: "100%", height: "100dvh" }}>
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Panels/Main page header",
  component: PageMenuHeaderStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof PageMenuHeaderStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
/** One menu header below Main chrome holds the selected view’s controls. */
export const WithClosedViewMenu: Story = {
  id: "pstdio-workbench-reference-core-api-page-menu-header--with-closed-view-menu",
  args: { withMenu: true },
};
/** A page without view controls omits the menu header and keeps Main navigation. */
export const WithoutViewMenus: Story = {
  id: "pstdio-workbench-reference-core-api-page-menu-header--without-view-menus",
  args: { withMenu: false },
};
