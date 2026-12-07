import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ResourceActionMenu, WindowTitleBar } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useId, useState } from "react";
import { createWorkbench } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";
import { RegionTabMenu } from "./region-tab-menu";
import { WorkbenchTabWindowContext } from "./tab-window-context";
import { useTabContextMenu } from "./use-tab-context-menu";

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
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Tool content</p> },
    });
    const page = { kind: "page", extensionId: "example", id: "tools" } as const;
    instance.pages.registerPage({
      id: "tools",
      ref: page,
      path: "tools",
      modeId: "project",
      main: { kind: "panels" },
      slots: [
        { id: "tool", region: "main", item: { kind: "view", view: { kind: "view", id: "tool" }, presence: "open" } },
      ],
    });
    instance.pageLocations.setProject("example");
    instance.pageLocations.navigate({ kind: "page", page });
    return instance;
  });
  const placement = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.main.widgets[0]!);
  if (standalone) {
    return (
      <div style={{ height: "320px", width: "560px" }}>
        <Workbench
          workbench={workbench}
          titleBar={<WindowTitleBar platform="darwin">Tool</WindowTitleBar>}
          singleTab={{ region: "main", widgetId: placement.widgetId }}
        />
      </div>
    );
  }
  return (
    <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)" }}>
      <SdkButton id={triggerId} onClick={(event) => show(event.currentTarget)} onContextMenu={onContextMenu}>
        Tool actions
      </SdkButton>
      <p role="status">{openedWindow ? "Tool opened in a new window" : placement.tabRetention}</p>
      <ResourceActionMenu actions={[{ key: "new", label: "New tool", onClick: () => setCreated(true) }]}>
        <SdkButton>Add tool</SdkButton>
      </ResourceActionMenu>
      {created ? <p>Tool created</p> : null}
      <WorkbenchTabWindowContext.Provider value={desktop ? async () => setOpenedWindow(true) : undefined}>
        <RegionTabMenu menu={menu} label="Tool" groups={[]} placement={placement} workbench={workbench} />
      </WorkbenchTabWindowContext.Provider>
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Panels/Static tab actions",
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
