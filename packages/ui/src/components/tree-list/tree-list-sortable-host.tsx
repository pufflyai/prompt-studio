import { useDroppable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import type { ReactNode } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { TreeListDropIndicator } from "./tree-list-drop-indicator";
import { type TreeListGap, treeListGap } from "./tree-list-gap";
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
  return <div aria-hidden data-tree-list-drop-indicator={edge} style={edgePosition[edge]} />;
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
  children: (listeners: ReturnType<typeof useSortable>["listeners"]) => ReactNode;
}

// No grip glyph: the row or section header is the handle. Clicks pass through because the pointer sensor
// activates only after the cursor moves 4px (configured by the tree list). Items stay in place while dragging;
// the lifted item fades and the drop line shows where it lands.
export const SortableHost = (props: SortableHostProps) => {
  const { id, disabled, indicator, handle, liftedBg, highlighted, children } = props;
  const sortable = useSortable({ id, disabled });
  const edge = indicator?.lineId === id ? indicator.edge : undefined;
  const lifted = sortable.isDragging ? liftedBg : undefined;
  return (
    <div
      ref={sortable.setNodeRef}
      className="pstdio-tree-sortable-host"
      style={{
        opacity: sortable.isDragging ? 0.5 : 1,
        backgroundColor: highlighted ? undefined : semanticUiColor(lifted),
      }}
      data-tree-list-drop-group={highlighted ? "" : undefined}
      onPointerDownCapture={
        handle === "self"
          ? (event) => {
              if (canStartTreeListDrag(event.target)) sortable.listeners?.onPointerDown?.(event);
            }
          : undefined
      }
    >
      {children(sortable.listeners)}
      {edge ? <DropLine edge={edge} /> : null}
    </div>
  );
};

interface SectionGapProps {
  sectionId: string;
  nextSectionId?: string;
  gap: TreeListGap;
  indicator: TreeListDropIndicator | null;
}

// The last drop zone uses the tree's existing padding instead of adding a section gap.
export const SectionGap = (props: SectionGapProps) => {
  const { sectionId, nextSectionId, gap, indicator } = props;
  const id = toGapDragId(sectionId);
  const droppable = useDroppable({ id, data: { nextSectionId } });
  return (
    <div
      ref={droppable.setNodeRef}
      style={{
        position: nextSectionId ? "relative" : "absolute",
        top: nextSectionId ? undefined : "100%",
        width: "100%",
        paddingBlockStart: treeListGap(nextSectionId ? gap : "xs"),
        flexShrink: 0,
      }}
    >
      {indicator?.lineId === id ? <DropLine edge="middle" /> : null}
    </div>
  );
};
