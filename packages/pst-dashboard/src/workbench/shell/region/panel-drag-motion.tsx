import { useDndMonitor } from "@dnd-kit/core";
import type { RefObject } from "react";
import type { WorkbenchCore } from "../../model";
import { type PanelCarry, startPanelCarry } from "./panel-carry";
import { panelLane } from "./panel-lanes";

interface PanelDragMotionProps {
  workbench: WorkbenchCore;
  carry: RefObject<PanelCarry | undefined>;
  /**
   * How far the pointer has gone since the panel was grabbed. dnd-kit's own delta drops whatever
   * distance the panel was carried each time a change in the page makes it measure the header again.
   */
  traveled: RefObject<{ x: number; y: number }>;
}

/** Keeps the live panels under the pointer in step with the drag. */
export const PanelDragMotion = (props: PanelDragMotionProps) => {
  const { workbench, carry, traveled } = props;
  useDndMonitor({
    onDragMove: ({ active, over }) => {
      const region = active.data.current?.panelRegion;
      const delta = traveled.current;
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
