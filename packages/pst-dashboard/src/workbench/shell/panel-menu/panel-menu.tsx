import { AttachedMenu, ResizableSplitLayout } from "@pstdio/ui";
import { type ReactNode, useContext } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { WorkbenchMenuHeaderLayout } from "../header/menu-header-layout";
import { ViewActivityContext } from "../shared/view-activity-context";
import { useFloatingMenu, WorkbenchMenuHeaderProvider } from "./floating-menu-context";
import { WorkbenchPanelMenuSlot } from "./panel-menu-hosts";
import { PANEL_CONTENT_MIN_SIZE_PX } from "./panel-menu-sizing";
import { useWorkbenchPanelMenus, type WorkbenchPanelMenuView } from "./use-panel-menu";

const WorkbenchPanelMenu = ({ view }: { view: WorkbenchPanelMenuView }) => {
  const active = useContext(ViewActivityContext);
  return (
    <AttachedMenu data-workbench-panel-menu={view.region}>
      <WorkbenchPanelMenuSlot
        region={view.region}
        presentation="attached"
        active={active && view.has && !view.collapsed && Boolean(view.canAttach)}
      />
    </AttachedMenu>
  );
};
const MenuSplit = (props: { workbench: WorkbenchCore; view: WorkbenchPanelMenuView; children: ReactNode }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, view, children } = props;
  const singlePane = view.collapsed ? "content" : "panel";
  return (
    <ResizableSplitLayout
      minH="0"
      minW="0"
      layout={view.singlePane ? singlePane : "split"}
      resizable={!view.singlePane}
      resizableSide={view.side}
      resizablePanel={<WorkbenchPanelMenu view={view} />}
      contentPanel={children}
      collapsed={!view.has || view.collapsed || !view.canAttach}
      collapsible={view.collapsible}
      defaultSizePx={view.size.defaultPx}
      minSizePx={view.size.minPx}
      maxSizePx={view.size.maxPx}
      contentMinSizePx={PANEL_CONTENT_MIN_SIZE_PX}
      resizeLabel={translate("resizeNamed", { name: view.title })}
      separator="line"
      onSizeChange={(size) => workbench.layout.setRegionSize(view.region, size)}
      onCollapsedChange={view.onCollapsedChange}
    />
  );
};
const WorkbenchPanelMenuContents = (props: {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
  children: ReactNode;
}) => {
  const { workbench, panel, children } = props;
  const floating = useFloatingMenu();
  const [left, right, bottom] = useWorkbenchPanelMenus(workbench, panel, (view) => {
    if (!view.collapsed) view.onCollapsedChange(true);
    if (view.placementId && floating.ids.includes(view.placementId)) floating.setOpen(view.placementId, false);
  });
  return (
    <WorkbenchMenuHeaderLayout workbench={workbench} panel={panel}>
      <MenuSplit workbench={workbench} view={left!}>
        <MenuSplit workbench={workbench} view={right!}>
          <MenuSplit workbench={workbench} view={bottom!}>
            {children}
          </MenuSplit>
        </MenuSplit>
      </MenuSplit>
    </WorkbenchMenuHeaderLayout>
  );
};

export const WorkbenchPanelMenuLayout = (props: Parameters<typeof WorkbenchPanelMenuContents>[0]) => {
  const context = useFloatingMenu();
  const content = <WorkbenchPanelMenuContents {...props} />;
  return context.panel === props.panel ? (
    content
  ) : (
    <WorkbenchMenuHeaderProvider workbench={props.workbench} panel={props.panel}>
      {content}
    </WorkbenchMenuHeaderProvider>
  );
};
