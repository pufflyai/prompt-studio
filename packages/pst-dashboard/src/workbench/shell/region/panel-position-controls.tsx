import { mergeRefs } from "@chakra-ui/react";
import { useDraggable } from "@dnd-kit/core";
import { Header } from "@pstdio/ui";
import type { ComponentProps, MouseEvent, TouchEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import type { WorkbenchPositionedRegion } from "../../model/registries/layout/panel-positions";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { tabDragDestinations } from "./tab-drag-destinations";

const usePanelMovePositions = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion) => {
  useWorkbenchStore(workbench.modes.store, (state) => state.activeModeId);
  return useWorkbenchStore(
    workbench.layout.store,
    useShallow(() => workbench.shell.getPanelMoves(region)),
  );
};

export const usePanelPositionActions = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion) => {
  const { t: translate } = useWorkbenchTranslation();
  const content = useWorkbenchStore(workbench.pages.store, (state) =>
    region === "main" ? resolvePageContent(state) : undefined,
  );
  const positions = usePanelMovePositions(workbench, region);
  const destinations = useWorkbenchStore(
    workbench.layout.store,
    useShallow(() => (content ? workbench.getPanelDestinations(content.widgetId) : [])),
  );
  const transfers = content
    ? destinations.map((destination) => ({
        key: `move-view-${destination}`,
        label: translate(destination === "side" ? "moveToSide" : "moveToBottom"),
        icon: <WorkbenchIcon name={destination === "side" ? "PanelRight" : "PanelBottom"} size={14} />,
        onClick: () => workbench.movePanel(content.widgetId, destination),
      }))
    : [];
  const moves = positions.map((position) => ({
    key: `position-${position}`,
    label: translate(region === "activity" ? "moveActionBarToPosition" : "movePanelToPosition", {
      position: translate({ left: "toLeft", right: "toRight", top: "toTop", bottom: "toBottom" }[position]),
    }),
    icon: (
      <WorkbenchIcon
        name={{ left: "PanelLeft", right: "PanelRight", top: "PanelTop", bottom: "PanelBottom" }[position]}
        size={14}
      />
    ),
    onClick: () => workbench.shell.movePanelToward(region, position),
  }));
  return [...transfers, ...moves];
};

/** Tree rows and section headings start their own drag, so a press on one must not move the panel too. */
const interactive =
  'button,a,input,textarea,select,iframe,[role="tab"],[role="treeitem"],[role="button"],[role="menuitem"],[contenteditable="true"],[data-workbench-tab],[data-tree-list-focus-id],[data-tree-list-sortable-id],[data-action-bar-item]';

/** Only unused header space starts a whole-panel drag. Tab and control gestures keep their owners. */
export const usePanelDragSurface = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion) => {
  const { t: translate } = useWorkbenchTranslation();
  const positions = usePanelMovePositions(workbench, region);
  const page = useWorkbenchStore(workbench.pages.store, (state) =>
    region === "main" ? resolvePageContent(state) : undefined,
  );
  const canTransfer = useWorkbenchStore(workbench.layout.store, () =>
    page ? tabDragDestinations(workbench, page.widgetId).length > 0 : false,
  );
  // A page that another panel accepts moves there on its own. Otherwise the whole panel moves.
  const content = canTransfer ? page : undefined;
  const canMove = canTransfer || positions.length > 0;
  const floatingSide = useWorkbenchStore(
    workbench.layout.store,
    () => region === "side" && workbench.sidePanel.getMode() === "floating",
  );
  const fullscreenPanel = useWorkbenchStore(
    workbench.fullscreen.store,
    (state) => (region === "side" || region === "main") && state.active,
  );
  const disabled = !canMove || floatingSide || fullscreenPanel;
  const drag = useDraggable({
    id: content?.widgetId ?? `panel:${region}`,
    data: content ? { pageContent: true } : { panelRegion: region },
    disabled,
  });
  const empty = (event: MouseEvent | TouchEvent) => {
    const target = event.target as Element;
    if (!event.currentTarget.contains(target)) return false;
    const control = target.closest(interactive);
    const handle = content && target.closest("[data-workbench-page-drag-handle]");
    return handle ? !control || !handle.contains(control) : !control;
  };
  return {
    ref: drag.setNodeRef,
    tabIndex: 0,
    "aria-label": translate(
      {
        activity: "moveActivityPanel",
        main: "moveMainPanel",
        secondary: "moveSecondaryPanel",
        side: "moveSidePanel",
        sidenav: "moveSidenavPanel",
      }[region],
    ),
    "data-workbench-panel-drag": region,
    "data-workbench-page-drag": content?.widgetId,
    "data-panel-draggable": !disabled || undefined,
    "data-panel-dragging": drag.isDragging || undefined,
    layerStyle: "panelDragSurface",
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (empty(event)) drag.listeners?.onMouseDown?.(event);
    },
    onTouchStart: (event: TouchEvent<HTMLElement>) => {
      if (empty(event)) drag.listeners?.onTouchStart?.(event);
    },
  };
};

interface PanelDragHeaderProps extends ComponentProps<typeof Header> {
  workbench: WorkbenchCore;
  region: WorkbenchPositionedRegion;
}
export const PanelDragHeader = (props: PanelDragHeaderProps) => {
  const { workbench, region, children, ref, ...rest } = props;
  const drag = usePanelDragSurface(workbench, region);
  return (
    <Header {...drag} {...rest} ref={mergeRefs(drag.ref, ref)}>
      {children}
    </Header>
  );
};
