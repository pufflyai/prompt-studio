import { Box, Flex } from "@chakra-ui/react";
import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import type { WorkbenchCore } from "../../model";
import {
  panelPositions,
  resolveArrangement,
  resolvePanelPosition,
  type WorkbenchPanelPosition,
  type WorkbenchPositionedRegion,
} from "../../model/registries/layout/panel-positions";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ATTACHED_PANEL_DEFAULT_SIZE_PX, SECONDARY_PANEL_SIZE } from "../workbench/panel-default-sizes";
import { DockingPanel } from "./docking-panel";
import { activePanelElement } from "./panel-lanes";
import { useTabDrag } from "./tab-drag-context";

interface PanelInsertionTargetProps {
  workbench: WorkbenchCore;
  edge: WorkbenchPanelPosition;
  region: WorkbenchPositionedRegion;
  panel: boolean;
}

const tabEdgeAnchors = {
  left: { top: "0", bottom: "0", left: "0" },
  right: { top: "0", bottom: "0", right: "0" },
  top: { top: "0", left: "0", right: "0" },
  bottom: { bottom: "0", left: "0", right: "0" },
} as const;

const closedPanelSizes: Partial<Record<WorkbenchPositionedRegion, number>> = {
  side: ATTACHED_PANEL_DEFAULT_SIZE_PX,
  secondary: SECONDARY_PANEL_SIZE.defaultPx,
};

const isVertical = (edge: WorkbenchPanelPosition) => edge === "left" || edge === "right";

/** How much of the frame the panel takes at this edge. */
const landingSize = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion, edge: WorkbenchPanelPosition) => {
  const handle = activePanelElement(`[data-workbench-panel-drag="${region}"]`);
  const rect = (handle?.closest("[data-workbench-panel]") ?? handle)?.getBoundingClientRect();
  if (rect && region === "activity") return Math.min(rect.width, rect.height);
  const current = resolvePanelPosition(workbench.shell.getArrangement(), region);
  // An open panel keeps its footprint. Bottom moved beside Main becomes Side and takes its width.
  if (rect && isVertical(current) === isVertical(edge)) {
    const size = isVertical(edge) ? rect.width : rect.height;
    if (size) return size;
  }
  const owner = region === "secondary" && isVertical(edge) ? "side" : region;
  const saved =
    owner === "side" || owner === "secondary" ? workbench.layout.getLayout().regions[owner].size : undefined;
  return saved ?? workbench.layout.getRegionSize(owner)?.defaultPx ?? closedPanelSizes[owner];
};

const slideOut = { left: "-100% 0", right: "100% 0", top: "0 -100%", bottom: "0 100%" } as const;

const PanelDropPreview = (props: PanelInsertionTargetProps & { targetId: string; open: boolean }) => {
  const { workbench, edge, region, targetId, open } = props;
  const { activeTitle } = useTabDrag();
  const size = landingSize(workbench, region, edge);
  const extent = size ? `min(${size}px, 75%)` : "25%";
  return (
    <Box aria-hidden position="absolute" inset="0" overflow="clip" zIndex="overlay" pointerEvents="none">
      <Box
        data-workbench-edge-drop={open ? targetId : undefined}
        data-workbench-edge-position={edge}
        data-drop-active={open || undefined}
        position="absolute"
        {...tabEdgeAnchors[edge]}
        translate={open ? "0 0" : slideOut[edge]}
        transitionProperty="translate"
        transitionDuration={open ? "panel-open" : "panel-close"}
        transitionTimingFunction={open ? "enter" : "exit"}
        _motionReduce={{ transition: "none" }}
        style={isVertical(edge) ? { width: extent } : { height: extent }}
      >
        <DockingPanel title={activeTitle} />
      </Box>
    </Box>
  );
};

const PanelInsertionTarget = (props: PanelInsertionTargetProps) => {
  const { edge, region, panel } = props;
  const { drop, panelDrop } = useTabDrag();
  const { setNodeRef } = useDroppable({
    id: `edge:${panel ? "panel" : "tab"}:${region}:${edge}`,
    data: panel ? { panelRegion: region, position: edge } : { region, panelPosition: edge },
  });
  const highlighted = panel ? panelDrop === edge : drop?.region === region && drop.panelPosition === edge;
  const targetId = panel ? `panel-${edge}` : region;
  return (
    <>
      <Box
        ref={setNodeRef}
        aria-hidden
        data-workbench-edge-hit={targetId}
        data-workbench-edge-position={edge}
        position="absolute"
        {...tabEdgeAnchors[edge]}
        {...(isVertical(edge) ? { w: "3", h: "full" } : { w: "full", h: "3" })}
        zIndex="overlay"
      />
      <PanelDropPreview {...props} targetId={targetId} open={highlighted} />
    </>
  );
};

interface WorkbenchPanelDropFrameProps {
  workbench: WorkbenchCore;
  region: Exclude<WorkbenchPositionedRegion, "main">;
  children: ReactNode;
}

/** Invisible edge hit strips overlay the layout; a panel slides in at the targeted edge. */
export const WorkbenchPanelDropFrame = (props: WorkbenchPanelDropFrameProps) => {
  const { workbench, region, children } = props;
  const { activeId, destinations, activePanel } = useTabDrag();
  useWorkbenchStore(workbench.modes.store, (state) => state.activeModeId);
  const moving = region === "secondary" && activePanel === "main" ? "main" : region;
  // Derive from the subscribed layout so a completed move updates the next drag.
  const edges = useWorkbenchStore(
    workbench.layout.store,
    useShallow((state) => {
      const arrangement = resolveArrangement(state.layout.arrangement);
      const current = resolvePanelPosition(arrangement, moving);
      // The live panels show moves along their own lane. An edge only turns a panel the other way.
      if (activePanel === moving)
        return workbench.shell.getPanelPositions(moving).filter((edge) => isVertical(edge) !== isVertical(current));
      if (!activePanel && activeId && (region === "side" || region === "secondary") && destinations?.includes(region)) {
        const open = workbench.shell.getPanelPolicy(region).open;
        const widgets = state.layout.regions[region].widgets;
        const lastTab = widgets.length === 1 && widgets[0]?.widgetId === activeId;
        // Cross-region swaps belong to whole-panel drags; a tab keeps its destination region.
        const positions = workbench.shell
          .getPanelPositions(region)
          .filter((edge) => panelPositions[region].some((position) => position === edge));
        if (!open) return positions.length ? positions : [arrangement[region]];
        if (lastTab) return positions.filter((edge) => edge !== current);
      }
      return [];
    }),
  );

  const targets = Object.fromEntries(
    edges.map((edge) => [
      edge,
      <PanelInsertionTarget
        key={edge}
        workbench={workbench}
        edge={edge}
        region={moving}
        panel={Boolean(activePanel)}
      />,
    ]),
  );
  return (
    <Flex
      data-workbench-panel-drop-frame={region}
      position="relative"
      direction="column"
      flex="1"
      h="full"
      minH="0"
      minW="0"
      w="full"
    >
      {targets.top}
      <Flex flex="1" minH="0" minW="0">
        {targets.left}
        <Flex flex="1" minH="0" minW="0" position="relative">
          {children}
        </Flex>
        {targets.right}
      </Flex>
      {targets.bottom}
      {region === "activity" && activePanel ? (
        // Keep pointer movement and release in the host, including over Navigation and other iframe views.
        <Box
          data-workbench-panel-drag-shield=""
          aria-hidden
          layerStyle="panelDragging"
          position="absolute"
          inset="0"
          zIndex="overlay"
        />
      ) : null}
    </Flex>
  );
};
