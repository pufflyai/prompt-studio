import { useDndMonitor } from "@dnd-kit/core";
import type { RefObject } from "react";
import type { WorkbenchCore } from "../../model";
import { type PanelCarry, startPanelCarry } from "./panel-carry";
import { panelLane } from "./panel-lanes";

/** Keeps the live panels under the pointer in step with the drag. */
export const PanelDragMotion = (props: { workbench: WorkbenchCore; carry: RefObject<PanelCarry | undefined> }) => {
  const { workbench, carry } = props;
  useDndMonitor({
    onDragMove: ({ active, delta, over }) => {
      const region = active.data.current?.panelRegion;
      if (!region || (!delta.x && !delta.y)) return;
      if (!carry.current) {
        const lane = panelLane(workbench, region, delta);
        carry.current = lane && startPanelCarry(region, lane);
      }
      // A panel headed for an edge of another orientation leaves its lane.
      carry.current?.move(over?.data.current?.position ? { x: 0, y: 0 } : delta);
    },
  });
  return null;
};
