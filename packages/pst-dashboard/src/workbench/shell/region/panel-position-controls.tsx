import { mergeRefs } from "@chakra-ui/react";
import { useDraggable } from "@dnd-kit/core";
import { Header } from "@pstdio/ui";
import { type ComponentProps, createContext, type MouseEvent, type ReactNode, type TouchEvent, useState } from "react";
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

/** The top of a panel without a header of its own. As tall as the header of the other panels. */
const PANEL_TOP_PX = 40;

/** Only unused space at the top moves a panel. */
export const usePanelDragSurface = (
  workbench: WorkbenchCore,
  region: WorkbenchPositionedRegion,
  includesContent = false,
) => {
  const { t: translate } = useWorkbenchTranslation();
  const positions = usePanelMovePositions(workbench, region);
  const floatingSide = useWorkbenchStore(
    workbench.layout.store,
    () => region === "side" && workbench.sidePanel.getMode() === "floating",
  );
  const fullscreenPanel = useWorkbenchStore(
    workbench.fullscreen.store,
    (state) => (region === "side" || region === "main") && state.active,
  );
  const disabled = !positions.length || floatingSide || fullscreenPanel;
  const drag = useDraggable({
    id: `panel:${region}${includesContent ? ":body" : ""}`,
    data: { panelRegion: region },
    disabled,
  });
  const [overContent, setOverContent] = useState(false);
  const inContent = (event: MouseEvent | TouchEvent) => {
    const { clientY } = "touches" in event ? event.touches[0]! : event;
    return includesContent && clientY - event.currentTarget.getBoundingClientRect().top > PANEL_TOP_PX;
  };
  const canStart = (event: MouseEvent | TouchEvent) => {
    if (inContent(event)) return false;
    const target = event.target as Element;
    if (!event.currentTarget.contains(target)) return false;
    return !target.closest(interactive) && !target.closest("[data-workbench-breadcrumb]");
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
    "data-panel-draggable": !disabled || undefined,
    "data-panel-dragging": drag.isDragging || undefined,
    // The grab cursor shows only where a press would move the panel.
    layerStyle: overContent && !drag.isDragging ? undefined : "panelDragSurface",
    onMouseMove: includesContent ? (event: MouseEvent<HTMLElement>) => setOverContent(inContent(event)) : undefined,
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (canStart(event)) drag.listeners?.onMouseDown?.(event);
    },
    onTouchStart: (event: TouchEvent<HTMLElement>) => {
      if (canStart(event)) drag.listeners?.onTouchStart?.(event);
    },
  };
};

// A page has a separate drag source, even when the panel itself cannot move.
export const PageDrag = createContext<ReturnType<typeof useDraggable> | undefined>(undefined);

const MainPageDrag = ({ workbench, children }: { workbench: WorkbenchCore; children: ReactNode }) => {
  const page = useWorkbenchStore(workbench.pages.store, resolvePageContent);
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const enabled = useWorkbenchStore(
    workbench.layout.store,
    () => !!page && tabDragDestinations(workbench, page.widgetId).length > 0,
  );
  const drag = useDraggable({
    id: page?.widgetId ?? "main:no-page",
    data: { pageContent: true },
    disabled: fullscreen || !enabled,
  });
  return <PageDrag value={drag}>{children}</PageDrag>;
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
      {region === "main" ? <MainPageDrag workbench={workbench}>{children}</MainPageDrag> : children}
    </Header>
  );
};
