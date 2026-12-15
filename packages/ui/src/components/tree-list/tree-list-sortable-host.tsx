import { Box, type StackProps } from "@chakra-ui/react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { DropIndicator } from "../primitives/drop-indicator";
import type { TreeListDropIndicator } from "./tree-list-drop-indicator";
import { toGapDragId } from "./tree-list-reorder";

const edgePosition = {
  before: { top: "0", transform: "translateY(-50%)" },
  after: { bottom: "0", transform: "translateY(50%)" },
  middle: { top: "50%", transform: "translateY(-50%)" },
} as const;

export const canStartTreeListDrag = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return true;
  const control = target.closest("button, a, input, textarea, select, [role=button]");
  return !control || control.hasAttribute("data-tree-list-focus-id");
};

// The accent line marks the drop slot on the target's edge without shifting the rows.
export const DropLine = (props: { edge: TreeListDropIndicator["edge"] }) => {
  const { edge } = props;
  return <DropIndicator data-tree-list-drop-indicator={edge} {...edgePosition[edge]} />;
};

interface SortableHostProps {
  id: string;
  disabled?: boolean;
  indicator: TreeListDropIndicator | null;
  // Rows are their own drag handle; a section is dragged by its header only.
  handle: "self" | "child";
  liftedBg?: string;
  // A group the dragged row drops into.
  highlighted?: boolean;
  children: (listeners: ReturnType<typeof useDraggable>["listeners"]) => ReactNode;
}

// No grip glyph: the row or section header is the handle. Clicks pass through because the pointer sensor
// activates only after the cursor moves 4px (configured by the tree list). Items stay in place while dragging;
// the lifted item fades and the drop line shows where it lands.
export const SortableHost = (props: SortableHostProps) => {
  const { id, disabled, indicator, handle, liftedBg, highlighted, children } = props;
  // Tree order is computed at drop time. Subscribe to this handle and drop
  // target directly so registering a sibling does not refresh every handle.
  const drag = useDraggable({ id, disabled });
  const drop = useDroppable({ id, resizeObserverConfig: { updateMeasurementsFor: [] } });
  const setNodeRef = useCombinedRefs(drag.setNodeRef, drop.setNodeRef);
  const edge = indicator?.lineId === id ? indicator.edge : undefined;
  const lifted = drag.isDragging ? liftedBg : undefined;
  return (
    <Box
      ref={setNodeRef}
      position="relative"
      w="full"
      minW="0"
      borderRadius="xs"
      opacity={drag.isDragging ? 0.5 : 1}
      bg={highlighted ? undefined : lifted}
      layerStyle={highlighted ? "dropTarget" : undefined}
      data-tree-list-drop-group={highlighted ? "" : undefined}
      onPointerDownCapture={
        handle === "self"
          ? (event) => {
              if (canStartTreeListDrag(event.target)) drag.listeners?.onPointerDown?.(event);
            }
          : undefined
      }
    >
      {children(drag.listeners)}
      {edge ? <DropLine edge={edge} /> : null}
    </Box>
  );
};

interface SectionGapProps {
  sectionId: string;
  nextSectionId?: string;
  gap: StackProps["gap"];
  indicator: TreeListDropIndicator | null;
}

// The last drop zone uses the tree's existing padding instead of adding a section gap.
export const SectionGap = (props: SectionGapProps) => {
  const { sectionId, nextSectionId, gap, indicator } = props;
  const id = toGapDragId(sectionId);
  const droppable = useDroppable({ id, data: { nextSectionId } });
  return (
    <Box
      ref={droppable.setNodeRef}
      position={nextSectionId ? "relative" : "absolute"}
      top={nextSectionId ? undefined : "100%"}
      w="full"
      pt={nextSectionId ? gap : "xs"}
      flexShrink={0}
    >
      {indicator?.lineId === id ? <DropLine edge="middle" /> : null}
    </Box>
  );
};
