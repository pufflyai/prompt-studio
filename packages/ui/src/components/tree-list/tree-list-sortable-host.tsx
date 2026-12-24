import { Box, type StackProps } from "@chakra-ui/react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { DropPlaceholder } from "../primitives/drag-image";
import type { TreeListNode } from "./tree-list.types";
import type { TreeListPreview } from "./tree-list-preview";
import { toGapDragId } from "./tree-list-reorder";

export const canStartTreeListDrag = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return true;
  const control = target.closest("button, a, input, textarea, select, [role=button]");
  return !control || control.hasAttribute("data-tree-list-focus-id");
};

// A row the host moves with a native drag (for example to pin it) must not also start a pointer reorder,
// which would capture the drag and drop it back on itself.
export const isSortableNode = (node: TreeListNode, movable: boolean) =>
  node.canReorder !== false && !(movable && node.canDrag);

interface SortableHostProps {
  id: string;
  disabled?: boolean;
  preview: TreeListPreview;
  section?: boolean;
  // Rows are their own drag handle; a section is dragged by its header only.
  handle: "self" | "child";
  // A group the dragged row drops into.
  highlighted?: { top: number; bottom: number };
  children: (listeners: ReturnType<typeof useDraggable>["listeners"]) => ReactNode;
}

export const SortableHost = (props: SortableHostProps) => {
  const { id, disabled, preview, handle, highlighted, children } = props;
  // Tree order is computed at drop time. Subscribe to this handle and drop
  // target directly so registering a sibling does not refresh every handle.
  const drag = useDraggable({ id, disabled });
  const drop = useDroppable({ id, resizeObserverConfig: { updateMeasurementsFor: [] } });
  const offset = preview?.offset(id);
  const placeholder = preview?.placeholder?.id === id ? preview.placeholder.edge : undefined;
  const setNodeRef = useCombinedRefs(drag.setNodeRef, drop.setNodeRef);
  return (
    <Box
      ref={setNodeRef}
      data-tree-list-sortable-id={id}
      data-tree-preview={preview ? "" : undefined}
      position="relative"
      w="full"
      minW="0"
      borderRadius="xs"
      style={{ opacity: drag.isDragging ? 0 : undefined }}
      css={
        highlighted ? { "--drop-top": `${highlighted.top}px`, "--drop-bottom": `${highlighted.bottom}px` } : undefined
      }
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
      <Box
        position="relative"
        transform={!props.section && offset ? `translateY(${offset}px)` : undefined}
        pointerEvents={(!props.section && preview) || drag.isDragging ? "none" : undefined}
        transition={preview ? "transform {durations.fast} {easings.enter}" : undefined}
        _motionReduce={{ transition: "none" }}
      >
        {children(drag.listeners)}
        {placeholder ? (
          <Box
            position="absolute"
            inset="0"
            pointerEvents="none"
            transform={props.section && offset ? `translateY(${offset}px)` : undefined}
          >
            <DropPlaceholder edge={placeholder === "inside" ? "after" : placeholder} />
          </Box>
        ) : null}
      </Box>
    </Box>
  );
};

interface SectionGapProps {
  sectionId: string;
  nextSectionId?: string;
  gap: StackProps["gap"];
}

// The last drop zone uses the tree's existing padding instead of adding a section gap.
export const SectionGap = (props: SectionGapProps) => {
  const { sectionId, nextSectionId, gap } = props;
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
    />
  );
};
