import { type DragMoveEvent, useDndMonitor } from "@dnd-kit/core";
import { useRef, useState } from "react";
import { shallow } from "zustand/shallow";
import { reorderShift } from "../primitives/reorder-motion";
import type { TreeListSection } from "./tree-list.types";
import { dropTargetFor } from "./tree-list-drag-handling";
import type { TreeListDropTarget } from "./tree-list-drop";
import type { VirtualRow } from "./tree-list-model";
import { isSectionDragId, toSectionDragId, toSectionTailId } from "./tree-list-reorder";

export interface TreeDrag {
  id: string;
  /** The space the item takes up in the list, including the gap that moves with a group. */
  height: number;
  target: TreeListDropTarget | null;
}

// A shared drag can move between independently scrolling trees. Their sections form
// one list, so the rows between the old and new place shift together and none overlap.
// The registered droppable boxes stay stationary.
export const treeListPreview = (sections: TreeListSection[], drag: TreeDrag | null) => {
  if (!drag?.target) return null;
  const { target, id, height } = drag;
  const { positions, slot, groupId, groupEnd } = previewPositions(sections, target);
  const source = positions.get(id) ?? Infinity;
  // The slot after a dragged section follows all its rows.
  const group = sections.find((section) => toSectionDragId(section.id) === id);
  const end = group ? positions.get(toSectionTailId(group.id))! : source;
  if (slot === source || slot === end + 1) return null;
  const offset = (key: string) => reorderShift(positions.get(key) ?? Infinity, source, slot) * height;
  // The drop boxes stay stationary, but the highlight must include the
  // displaced header and the new insertion space at either end.
  const groupInsets = {
    top: groupId ? offset(toSectionDragId(groupId)) : 0,
    bottom: groupId && source >= groupEnd ? -height : 0,
  };
  return { offset, groupId, groupInsets };
};

export type TreeListPreview = ReturnType<typeof treeListPreview>;

// Rows keep animating while the dragged item returns to where it started.
const restingPreview: TreeListPreview = {
  offset: () => 0,
  groupId: undefined,
  groupInsets: { top: 0, bottom: 0 },
};

const previewPositions = (sections: TreeListSection[], target: TreeListDropTarget) => {
  const positions = new Map<string, number>();
  for (const section of sections) {
    positions.set(toSectionDragId(section.id), positions.size);
    for (const node of section.nodes) positions.set(node.id, positions.size);
    positions.set(toSectionTailId(section.id), positions.size);
  }
  const over = sections.find((section) =>
    target.kind === "section" ? section.id === target.id : section.nodes.some((node) => node.id === target.id),
  );
  if (!over) return { positions, slot: Infinity, groupId: undefined, groupEnd: Infinity };
  const tail = positions.get(toSectionTailId(over.id))!;
  const into = { groupId: over.label ? over.id : undefined, groupEnd: tail };
  if (target.kind === "node")
    return { positions, slot: positions.get(target.id)! + Number(target.edge === "after"), ...into };
  if (target.edge === "inside") return { positions, slot: tail, ...into };
  // Behind a labeled group is outside it. A bare run has no edge to cross.
  const behind = tail + Number(Boolean(over.label));
  const slot = target.edge === "before" ? positions.get(toSectionDragId(over.id))! : behind;
  return { positions, slot, groupId: undefined, groupEnd: Infinity };
};

export const useTreeDragPreview = (sections: TreeListSection[]) => {
  // The shared drop registry changes whenever another section opens or closes.
  // Only an actual drag can change the preview or reveal empty drop zones.
  const [drag, setDrag] = useState<TreeDrag | null>(null);
  const gap = useRef(0);
  const updateDrag = (event: DragMoveEvent) => {
    const id = String(event.active.id);
    const height = (event.active.rect.current.initial?.height ?? 0) + (isSectionDragId(id) ? gap.current : 0);
    const target = dropTargetFor(event);
    setDrag((current) =>
      current?.height === height && shallow(current.target, target) ? current : { id, height, target },
    );
  };
  useDndMonitor({
    onDragStart: ({ active, activatorEvent }) => {
      const list = (activatorEvent.target as Element | null)?.closest("[data-reorder-list]");
      gap.current = (list && Number.parseFloat(getComputedStyle(list).columnGap)) || 0;
      setDrag({ id: String(active.id), height: 0, target: null });
    },
    onDragMove: updateDrag,
    onDragOver: updateDrag,
    onDragEnd: () => setDrag(null),
    onDragCancel: () => setDrag(null),
  });
  const preview = treeListPreview(sections, drag) ?? (drag ? restingPreview : null);
  return { drag, preview };
};

/**
 * A row that leaves the pinned header closes the header, not the scrolling list below it.
 * Rows moving up there would slide under the edge of the scroll area, so the rest moves down.
 */
export const keepBelowHeader = (sections: TreeListSection[], preview: TreeListPreview): TreeListPreview => {
  const lifted = sections[0] && preview ? preview.offset(toSectionDragId(sections[0].id)) : 0;
  if (!preview || lifted >= 0) return preview;
  const { top, bottom } = preview.groupInsets;
  return {
    ...preview,
    offset: (key) => preview.offset(key) - lifted,
    groupInsets: { top: top - lifted, bottom: bottom + lifted },
  };
};

// Virtual rows have independent measured boxes. Carry a root's displacement
// through the branch, and temporarily fold the branch being lifted.
export const virtualTreePreview = (rows: VirtualRow[], source?: string, preview: TreeListPreview = null) => {
  const offsets = new Map<string, number>();
  if (!source) return { rows, offsets };
  let root = "";
  const visible = rows.filter((row) => {
    const section = toSectionDragId(row.sectionId);
    if (row.kind === "section-header") return true;
    if (section === source) return false;
    if (row.kind === "group-header" || (row.kind === "node" && row.level === 0)) {
      root = row.node.id;
      if (row.kind === "node") return true;
    }
    const tail = row.kind === "section-empty" || row.key.startsWith("page:section:");
    const owner = tail ? toSectionTailId(row.sectionId) : root;
    if (owner === source) return false;
    offsets.set(row.key, preview?.offset(owner) ?? 0);
    return true;
  });
  return { rows: visible, offsets };
};
