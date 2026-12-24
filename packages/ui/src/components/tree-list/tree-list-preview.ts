import { type DragMoveEvent, useDndMonitor } from "@dnd-kit/core";
import { useState } from "react";
import { shallow } from "zustand/shallow";
import { reorderShift } from "../primitives/reorder-motion";
import type { TreeListSection } from "./tree-list.types";
import { dragPointerY, dropTargetFor } from "./tree-list-drag-handling";
import type { TreeListDropTarget } from "./tree-list-drop";
import type { VirtualRow } from "./tree-list-model";
import { toSectionDragId } from "./tree-list-reorder";

export interface TreeDrag {
  id: string;
  height: number;
  target: TreeListDropTarget | null;
}

// A shared drag can move between independently scrolling trees. Each closes
// or opens its own gap, keeping the registered droppable boxes stationary.
export const treeListPreview = (sections: TreeListSection[], drag: TreeDrag | null) => {
  if (!drag?.target) return null;
  const { target, id, height } = drag;
  const { positions, slot, groupId, groupEnd } = previewPositions(sections, target);
  const source = positions.get(id) ?? Infinity;
  // The slot after a dragged section follows all its children.
  const children = sections.find((section) => toSectionDragId(section.id) === id)?.nodes.length ?? 0;
  // Moving the last child behind its labeled section changes membership without changing its slot.
  const leavesGroup =
    target.kind === "section" &&
    target.edge === "after" &&
    sections.some((section) => section.id === target.id && section.label && section.nodes.at(-1)?.id === id);
  if (slot === source || (slot === source + 1 + children && !leavesGroup)) return null;
  const offset = (key: string) => reorderShift(positions.get(key) ?? Infinity, source, slot) * height;
  // The drop boxes stay stationary, but the highlight must include the
  // displaced header and the new insertion space at either end.
  const groupInsets = {
    top: groupId ? offset(toSectionDragId(groupId)) : 0,
    bottom: groupId && source >= groupEnd ? -height : 0,
  };
  const placeholder =
    slot !== Infinity
      ? { id: target.kind === "node" ? target.id : toSectionDragId(target.id), edge: target.edge }
      : undefined;
  return { offset, groupId, groupInsets, placeholder };
};

export type TreeListPreview = ReturnType<typeof treeListPreview>;

const previewPositions = (sections: TreeListSection[], target: TreeListDropTarget) => {
  const positions = new Map<string, number>();
  let groupId: string | undefined;
  let slot = Infinity;
  let groupEnd = Infinity;
  for (const section of sections) {
    const start = positions.size;
    positions.set(toSectionDragId(section.id), start);
    for (const node of section.nodes) positions.set(node.id, positions.size);
    if (target.kind === "node") {
      const index = positions.get(target.id);
      if (index === undefined || index <= start) continue;
      slot = index + Number(target.edge === "after");
    } else {
      if (section.id !== target.id) continue;
      slot = target.edge === "before" ? start : positions.size;
      if (target.edge !== "inside") continue;
    }
    groupEnd = positions.size;
    groupId = section.label ? section.id : undefined;
  }
  return { positions, slot, groupId, groupEnd };
};

export const useTreeDragPreview = (sections: TreeListSection[]) => {
  // The shared drop registry changes whenever another section opens or closes.
  // Only an actual drag can change the preview or reveal empty drop zones.
  const [drag, setDrag] = useState<TreeDrag | null>(null);
  const updateDrag = (event: DragMoveEvent) => {
    const id = String(event.active.id);
    const height = event.active.rect.current.initial?.height ?? 0;
    const target = dropTargetFor(id, event.over, dragPointerY(event.activatorEvent, event.delta.y));
    setDrag((current) =>
      current?.height === height && shallow(current.target, target) ? current : { id, height, target },
    );
  };
  useDndMonitor({
    onDragStart: ({ active }) => setDrag({ id: String(active.id), height: 0, target: null }),
    onDragMove: updateDrag,
    onDragOver: updateDrag,
    onDragEnd: () => setDrag(null),
    onDragCancel: () => setDrag(null),
  });
  const preview = treeListPreview(sections, drag);
  return { drag, preview };
};

// Virtual rows have independent measured boxes. Carry a root's displacement
// through the branch, and temporarily fold the branch being lifted.
export const virtualTreePreview = (rows: VirtualRow[], source?: string, preview: TreeListPreview = null) => {
  const offsets = new Map<string, number>();
  if (!source) return { rows, offsets, preview };
  let root = "";
  const visible = rows.filter((row) => {
    const section = toSectionDragId(row.sectionId);
    if (row.kind === "section-header") return true;
    if (section === source) return false;
    if (row.kind === "group-header" || (row.kind === "node" && row.level === 0)) {
      root = row.node.id;
      if (row.kind === "node") return true;
    }
    const owner = row.kind === "section-empty" || row.key.startsWith("page:section:") ? section : root;
    if (owner === source) return false;
    offsets.set(row.key, preview?.offset(owner) ?? 0);
    return true;
  });
  const placeholder = preview?.placeholder;
  if (!placeholder || placeholder.edge === "before") return { rows: visible, offsets, preview };
  // Each virtual host spans one row. Anchor after the last visible row of the branch.
  let branch = "";
  let anchor: VirtualRow | undefined;
  for (const row of visible) {
    if (row.kind === "section-header" || row.kind === "section-empty" || row.key.startsWith("page:section:"))
      branch = "";
    if (row.kind === "group-header" || (row.kind === "node" && row.level === 0)) branch = row.node.id;
    if (placeholder.id === toSectionDragId(row.sectionId) || placeholder.id === branch) anchor = row;
  }
  if (!anchor || anchor.kind === "section-header") return { rows: visible, offsets, preview };
  const id = anchor.kind === "node" && anchor.level === 0 ? anchor.node.id : anchor.key;
  return { rows: visible, offsets, preview: { ...preview, placeholder: { ...placeholder, id } } };
};
