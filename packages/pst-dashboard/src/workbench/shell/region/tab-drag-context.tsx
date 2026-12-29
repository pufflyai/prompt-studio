import { Box } from "@chakra-ui/react";
import {
  DndContext,
  type DragOverEvent,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDndContext,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { DragImage, lockToAxis, ReorderSettle } from "@pstdio/ui";
import { createContext, type ReactNode, useContext, useId, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelRegion, WorkbenchTabPosition } from "../../model";
import { openPanelAsPage, panelPageDropTarget } from "../../model/controllers/composition/panel-page-drop";
import { findPlacementByWidgetId } from "../../model/registries/layout/layout-operations";
import {
  resolvePanelPosition,
  type WorkbenchPanelPosition,
  type WorkbenchPositionedRegion,
} from "../../model/registries/layout/panel-positions";
import { planTrayDrop } from "../../model/registries/layout/tray-tabs";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { batchWorkbenchChanges } from "../../model/shared/store/workbench-batch";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { DockedPanelPreview } from "./docked-panel-preview";
import type { PanelCarry } from "./panel-carry";
import { PanelDragMotion } from "./panel-drag-motion";
import { panelDropCollision } from "./panel-drop-collision";
import { findPanel } from "./panel-lanes";
import { tabDragDestinations } from "./tab-drag-destinations";
import { tabEdgeDropCollisions, tabHeaderDropCollisions } from "./tab-edge-drop-collision";

interface TabDrop {
  region: WorkbenchPanelRegion;
  position: WorkbenchTabPosition;
  widgetId?: string;
  edge?: "before" | "after";
  panelPosition?: WorkbenchPanelPosition;
}
const panelNames = {
  activity: "activityBar",
  main: "main",
  secondary: "bottomPanel",
  side: "sidePanel",
  sidenav: "sidenav",
} as const;
const draggedPlacement = (workbench: WorkbenchCore, id: string) => {
  const content = workbench.pages.getContent();
  return content?.widgetId === id ? content : findPlacementByWidgetId(workbench.layout.getLayout(), id)?.placement;
};
/** The panel already slid in during the drag, so the layout skips its own opening motion. */
const openInPlace = () =>
  requestAnimationFrame(() => {
    for (const region of ["side", "secondary"] as const)
      for (const opening of findPanel(region)?.parentElement?.getAnimations() ?? []) opening.finish();
  });
const TabDragContext = createContext<{
  activeId?: string;
  activeTitle?: string;
  drop?: TabDrop;
  destinations?: WorkbenchPanelRegion[];
  activePanel?: WorkbenchPositionedRegion;
  panelDrop?: WorkbenchPanelPosition;
}>({});
export const useTabDrag = () => useContext(TabDragContext);

export const WorkbenchTabDragProvider = (props: { workbench: WorkbenchCore; children: ReactNode }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, children } = props;
  const [activeId, setActiveId] = useState<string>();
  const [activePanel, setActivePanel] = useState<WorkbenchPositionedRegion>();
  // Only an in-flight drag needs to recompute its destinations on layout changes.
  const dragging = Boolean(activeId || activePanel);
  useWorkbenchStore(workbench.layout.store, (state) => dragging && state.layout);
  useWorkbenchStore(workbench.modes.store, (state) => dragging && state.activeModeId);
  const [panelDrop, setPanelDrop] = useState<WorkbenchPanelPosition>();
  const [drop, setDrop] = useState<TabDrop>();
  const pointerX = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | undefined>(undefined);
  const traveled = useRef({ x: 0, y: 0 });
  const carry = useRef<PanelCarry | undefined>(undefined);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
  );
  const destinationsFor = (id: string) => tabDragDestinations(workbench, id);
  const finish = (commit = false) => {
    pointerX.current = undefined;
    origin.current = undefined;
    traveled.current = { x: 0, y: 0 };
    carry.current?.release(commit);
    carry.current = undefined;
    setActiveId(undefined);
    setActivePanel(undefined);
    setPanelDrop(undefined);
    setDrop(undefined);
  };
  const resolveDrop = (event: DragOverEvent) => {
    const data = event.over?.data.current;
    if (
      !data?.region ||
      event.over?.id === event.active.id ||
      !destinationsFor(String(event.active.id)).includes(data.region)
    )
      return undefined;
    const layout = workbench.layout.getLayout();
    const placement = draggedPlacement(workbench, String(event.active.id));
    if (!placement) return undefined;
    const region = data.region as WorkbenchPanelRegion;
    const widgets = layout.regions[region].widgets;
    const widgetId = data.widgetId as string | undefined;
    const before =
      event.over &&
      pointerX.current !== undefined &&
      pointerX.current < event.over.rect.left + event.over.rect.width / 2;
    let position: WorkbenchTabPosition = "end";
    if (widgetId) position = before ? { beforeWidgetId: widgetId } : { afterWidgetId: widgetId };
    const plan = planTrayDrop(widgets, placement, position);
    const index = plan.widgets.findIndex((widget) => widget.widgetId === placement.widgetId);
    const next = plan.widgets[index + 1];
    const previous = plan.widgets[index - 1];
    // Anchor to the hovered tab when its neighbor might be hidden or scrolled away.
    const after = !next || (previous && previous.widgetId === widgetId);
    return {
      region,
      position,
      widgetId: after ? previous?.widgetId : next.widgetId,
      edge: after ? "after" : "before",
      panelPosition: data.panelPosition as WorkbenchPanelPosition | undefined,
    } satisfies TabDrop;
  };
  const placement = activeId ? draggedPlacement(workbench, activeId) : undefined;
  const title = activePanel ? translate(panelNames[activePanel]) : (placement?.title ?? placement?.resource?.label);
  return (
    <TabDragContext
      value={{
        activeId,
        activeTitle: title,
        drop,
        activePanel,
        panelDrop,
        destinations: activeId ? destinationsFor(activeId) : [],
      }}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={(args) => {
          if (args.active.data.current?.panelRegion) {
            const { pointerCoordinates: pointer } = args;
            const from = origin.current;
            if (pointer && from) traveled.current = { x: pointer.x - from.x, y: pointer.y - from.y };
            return panelDropCollision(args, from);
          }
          pointerX.current = args.pointerCoordinates?.x;
          const destinations = destinationsFor(String(args.active.id));
          const tabs = tabHeaderDropCollisions(args).filter((collision) =>
            destinations.includes(collision.data?.droppableContainer.data.current?.region),
          );
          if (tabs.length) return tabs;
          const edges = tabEdgeDropCollisions(args).filter((collision) =>
            destinations.includes(collision.data?.droppableContainer.data.current?.region),
          );
          if (edges.length) return edges;
          const pointer = args.pointerCoordinates;
          const panel = pointer
            ? document
                .elementFromPoint(pointer.x, pointer.y)
                ?.closest("[data-workbench-panel]")
                ?.getAttribute("data-workbench-panel")
            : undefined;
          return pointerWithin(args)
            .filter((collision) => collision.data?.droppableContainer.data.current?.region === panel)
            .filter((collision) => destinations.includes(collision.data?.droppableContainer.data.current?.region))
            .sort((a, b) => {
              const area = (id: typeof a.id) => {
                const rect = args.droppableRects.get(id);
                return rect ? rect.width * rect.height : Infinity;
              };
              return area(a.id) - area(b.id);
            });
        }}
        onDragStart={(event) => {
          if (event.active.data.current?.panelRegion) {
            const input = event.activatorEvent as MouseEvent | TouchEvent;
            const point = "touches" in input ? input.touches[0] : input;
            origin.current = { x: point.clientX, y: point.clientY };
            setActivePanel(event.active.data.current.panelRegion);
          } else setActiveId(String(event.active.id));
        }}
        onDragOver={(event) => {
          setDrop(resolveDrop(event));
          setPanelDrop(event.over?.data.current?.position);
        }}
        onDragMove={(event) => {
          setDrop(resolveDrop(event));
          setPanelDrop(event.over?.data.current?.position);
        }}
        onDragCancel={() => finish()}
        onDragEnd={(event) => {
          if (event.active.data.current?.panelRegion) {
            const edge = event.over?.data.current;
            finish(!edge);
            if (!edge) return;
            workbench.shell.repositionPanel(edge.panelRegion, edge.position);
            openInPlace();
            return;
          }
          const target = resolveDrop(event);
          finish();
          if (
            target?.region === "main" &&
            !workbench.shell.getPanelPolicy("main").acceptsTabs &&
            panelPageDropTarget(workbench, String(event.active.id))
          ) {
            void openPanelAsPage(workbench, String(event.active.id)).catch((error) =>
              reportUserActionError(workbench, translate("openPage"), error),
            );
            return;
          }
          if (target)
            batchWorkbenchChanges(() => {
              if (
                target.panelPosition &&
                target.panelPosition !== resolvePanelPosition(workbench.shell.getArrangement(), target.region)
              )
                workbench.shell.repositionPanel(target.region, target.panelPosition);
              workbench.movePanel(String(event.active.id), target.region, target.position);
              if (target.panelPosition && target.region === "side")
                workbench.shell.setSidePanelPresentation("attached");
            });
          if (target?.panelPosition) openInPlace();
        }}
      >
        <PanelDragMotion workbench={workbench} carry={carry} traveled={traveled} />
        <ReorderSettle skip={isPanelDrag} />
        {children}
        {activeId ? <TabOverlay title={placement?.title ?? placement?.resource?.label} /> : null}
      </DndContext>
    </TabDragContext>
  );
};

const hasVisibleTabEdge = (anchor: HTMLElement, edge: TabDrop["edge"]) => {
  const viewport = anchor.closest('[data-scope="scroll-area"][data-part="viewport"]');
  const bounds = anchor.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return false;
  if (!viewport) return true;
  const clip = viewport.getBoundingClientRect();
  const x = edge === "after" ? bounds.right : bounds.left;
  return x >= clip.left && x <= clip.right;
};

export const WorkbenchTabDropTarget = (props: { region: WorkbenchPanelRegion; visible?: boolean }) => {
  const { region, visible = true } = props;
  const { activeId, activeTitle, drop, destinations } = useTabDrag();
  const id = useId();
  const dragging = Boolean(activeId && visible);
  const allowed = dragging && Boolean(destinations?.includes(region));
  const { setNodeRef } = useDroppable({ id, data: { region }, disabled: !allowed });
  const { droppableContainers } = useDndContext();
  // Use a panel preview if the insertion edge cannot be seen in the tab strip.
  const anchor = drop?.widgetId && droppableContainers.get(drop.widgetId)?.node.current;
  const highlighted = allowed && drop?.region === region && !drop.panelPosition;
  const reordering = activeId && droppableContainers.get(activeId)?.data.current?.region === region;
  return (
    <Box
      ref={setNodeRef}
      data-workbench-tab-drop={region}
      data-drop-active={highlighted || undefined}
      position="absolute"
      inset="0"
      zIndex="dropdown"
      // Keep tab drag events out of iframes, including release over a disallowed
      // destination. Native file drops still reach the guest outside tab drags.
      pointerEvents={dragging ? "auto" : "none"}
      visibility={dragging ? "visible" : "hidden"}
    >
      {highlighted && !reordering && (!anchor || !hasVisibleTabEdge(anchor, drop.edge)) ? (
        <DockedPanelPreview title={activeTitle} />
      ) : null}
    </Box>
  );
};

// A tab slides along its strip, and comes along once dragged toward another panel.
const tabLane = [lockToAxis("x", true)];
const isPanelDrag = (data: Record<string, unknown> | undefined) => Boolean(data?.panelRegion);

const TabOverlay = ({ title }: { title?: string }) => {
  const { activeNode, active } = useDndContext();
  const tab = activeNode?.hasAttribute("data-workbench-tab") && activeNode;
  return (
    <Box asChild pointerEvents="none">
      <DragOverlay
        dropAnimation={null}
        modifiers={tab ? tabLane : undefined}
        style={{ zIndex: "var(--chakra-z-index-overlay)" }}
      >
        {tab ? <DragImage source={tab} /> : null}
        {active?.data.current?.pageContent ? (
          <Box layerStyle="floatingBar" textStyle="label/XS/medium">
            {title}
          </Box>
        ) : null}
      </DragOverlay>
    </Box>
  );
};
