import { Box, Flex } from "@chakra-ui/react";
import { useDroppable } from "@dnd-kit/core";
import { DropPlaceholder } from "@pstdio/ui";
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

// The preview keeps the panel gap on the side that faces the remaining content.
const previewGap = {
  left: { pr: "panel-gap" },
  right: { pl: "panel-gap" },
  top: { pb: "panel-gap" },
  bottom: { pt: "panel-gap" },
} as const;

const PanelDropPreview = (props: PanelInsertionTargetProps & { targetId: string }) => {
  const { workbench, edge, region, targetId } = props;
  const { activeTitle } = useTabDrag();
  // A moved panel keeps its current footprint; a closed panel opens at its saved size.
  const handle = document.querySelector(`[data-workbench-panel-drag="${region}"]`);
  const rect = (handle?.closest("[data-workbench-panel]") ?? handle)?.getBoundingClientRect();
  const size =
    (rect && (edge === "left" || edge === "right" ? rect.width : rect.height)) ||
    (workbench.layout.getRegionSize(region)?.defaultPx ?? closedPanelSizes[region]);
  return (
    <Flex
      data-workbench-edge-drop={targetId}
      data-workbench-edge-position={edge}
      data-drop-active
      aria-hidden
      flex={`0 0 ${size ? `min(${size}px, 50%)` : "25%"}`}
      overflow="hidden"
      // Grow from the docked edge the way the panel opens.
      animation="panel-drop-preview {durations.panel-open} {easings.enter}"
      _motionReduce={{ animation: "none" }}
      {...previewGap[edge]}
    >
      <Flex layerStyle="panelDropPreview" direction="column" flex="1" minW="0" minH="0">
        <Flex
          flexShrink={0}
          h="10"
          px="sm"
          align="center"
          borderBottomWidth="1px"
          borderColor="bg.drop/40"
          color="fg.muted"
        >
          <DropPlaceholder title={activeTitle} />
        </Flex>
      </Flex>
    </Flex>
  );
};

const PanelInsertionTarget = (props: PanelInsertionTargetProps) => {
  const { edge, region, panel } = props;
  const { drop } = useTabDrag();
  const { setNodeRef, isOver } = useDroppable({
    id: `edge:${panel ? "panel" : "tab"}:${region}:${edge}`,
    data: panel ? { panelRegion: region, position: edge } : { region, panelPosition: edge },
  });
  const highlighted = !panel && drop?.region === region && drop.panelPosition === edge;
  const targetId = panel ? `panel-${edge}` : region;
  return (
    <>
      <Box
        ref={setNodeRef}
        aria-hidden
        layerStyle={isOver ? "dropZone.active" : "panelDropPreview"}
        data-workbench-edge-hit={targetId}
        data-workbench-edge-position={edge}
        position="absolute"
        {...tabEdgeAnchors[edge]}
        {...(edge === "left" || edge === "right" ? { w: "3", h: "full" } : { w: "full", h: "3" })}
        zIndex="overlay"
      />
      {highlighted ? <PanelDropPreview {...props} targetId={targetId} /> : null}
    </>
  );
};

interface WorkbenchPanelDropFrameProps {
  workbench: WorkbenchCore;
  region: Exclude<WorkbenchPositionedRegion, "main">;
  children: ReactNode;
}

/** Edge hit strips overlay the layout; only the targeted edge reserves space, previewing the docked panel. */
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
      if (activePanel === moving) return workbench.shell.getPanelPositions(moving).filter((edge) => edge !== current);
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
