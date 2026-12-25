import type { MarmaladeState } from "./marmalade.types";
import { marmaladeAncestors } from "./marmalade-layers";
import { marmaladeBounds } from "./marmalade-text";

/** A group draws nothing itself, so its selection outlines the layers it holds. */
export const MarmaladeGroupOutlines = ({ state }: { state: MarmaladeState }) =>
  state.selectedIds.map((id) => {
    const boxes = state.document.layers
      .filter((layer) => layer.kind !== "group" && marmaladeAncestors(state, layer).some((parent) => parent.id === id))
      .map((layer) => {
        const bounds = marmaladeBounds(layer);
        return { ...bounds, x: layer.x + bounds.x, y: layer.y + bounds.y };
      });
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    return (
      <rect
        key={id}
        x={x}
        y={y}
        width={Math.max(...boxes.map((box) => box.x + box.width)) - x}
        height={Math.max(...boxes.map((box) => box.y + box.height)) - y}
        fill="none"
        stroke="var(--chakra-colors-border-accent)"
        strokeWidth={2}
        strokeDasharray="6 4"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
      />
    );
  });
