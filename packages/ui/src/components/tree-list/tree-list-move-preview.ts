import { createContext, useState } from "react";
import type { TreeListProps } from "./tree-list";
import { buildVirtualRows, type VirtualRow } from "./tree-list-model";

type Target = { id: string; position: "before" | "after" | "inside" };

const moveId = (row: VirtualRow) => (row.kind === "node" || row.kind === "group-header" ? row.node.id : row.key);

const previewSelection = (
  rows: VirtualRow[],
  moving: Set<string>,
  height: number,
  target: Target,
  offsets: Map<string, number>,
) => {
  const to = rows.findIndex((row) => row.kind === "node" && row.node.id === target.id);
  const destination = rows[to];
  if (destination?.kind !== "node") return;
  // A fixed row makes no room for a row from its own group, matching the host's optimistic move.
  const fromSameGroup = rows.some(
    (row) => row.kind === "node" && moving.has(row.node.id) && row.sectionId === destination.sectionId,
  );
  const previewOrder = destination.node.reorderPreview ?? (destination.node.canReorder !== false || !fromSameGroup);
  if (target.position !== "inside" && !previewOrder) return;
  let slot = to;
  if (target.position !== "before") {
    slot++;
    for (const row of rows.slice(slot)) {
      if (row.kind !== "node" || row.level <= destination.level) break;
      slot++;
    }
  }

  // The browser carries the grabbed row. Place its selected companions
  // in tree order and leave their entire block free at the destination.
  const lifted = rows.filter((row) => moving.has(moveId(row)));
  const remaining = rows.filter((row) => !moving.has(moveId(row)));
  const insertion = rows.slice(0, slot).filter((row) => !moving.has(moveId(row))).length;
  const projected = [...remaining.slice(0, insertion), ...lifted, ...remaining.slice(insertion)];
  if (target.position !== "inside" && projected.every((row, index) => row === rows[index])) {
    const sameParent = lifted.every(
      (row) =>
        row.kind === "node" &&
        ((row.parentNodeId && moving.has(row.parentNodeId)) ||
          (row.parentNodeId === destination.parentNodeId && row.sectionId === destination.sectionId)),
    );
    if (sameParent) return;
  }
  const original = new Map(rows.map((row, index) => [moveId(row), index]));
  for (const [index, row] of projected.entries())
    offsets.set(moveId(row), (index - original.get(moveId(row))!) * height);
};

export const treeMoveLayout = (tree: TreeListProps, source?: { id: string; height: number }, target?: Target) => {
  const offsets = new Map<string, number>();
  if (!source) return { expandedNodeIds: tree.expandedNodeIds, offsets, groupId: undefined };
  // Only fold the grabbed row. A selected ancestor must stay open so the
  // native drag source remains mounted to receive dragend, including Escape.
  const expandedNodeIds = tree.expandedNodeIds?.filter((id) => id !== source.id);
  if (!target) return { expandedNodeIds, offsets, groupId: undefined };
  const selected = tree.moveSelection ? [tree.activeNodeId ?? []].flat() : [];
  const moving = new Set(selected.includes(source.id) ? selected : [source.id]);
  // Include headings in the projection so a cross-section drag moves them
  // with the rows instead of placing a moving node on a stationary heading.
  const rows = buildVirtualRows(tree.sections, tree.expandedSectionIds ?? [], expandedNodeIds ?? []);
  for (const row of rows) {
    if (row.kind === "node" && row.parentNodeId && moving.has(row.parentNodeId)) moving.add(row.node.id);
  }
  if (!moving.has(target.id)) previewSelection(rows, moving, source.height, target, offsets);
  // Dropping into another group (for example pinning) outlines that whole group.
  const sectionOf = (id: string) => rows.find((row) => row.kind === "node" && row.node.id === id)?.sectionId;
  const targetSection = sectionOf(target.id);
  const groupId = targetSection !== sectionOf(source.id) ? targetSection : undefined;
  return { expandedNodeIds, offsets, moving, groupId };
};

export const useTreeMovePreview = (tree: TreeListProps) => {
  const [source, setSource] = useState<{ id: string; height: number }>();
  const [target, setTarget] = useState<Target>();
  if (!tree.onMoveNode) return null;
  const layout = treeMoveLayout(tree, source, target);
  return {
    ...layout,
    source: source?.id,
    target: layout.offsets.size ? target : undefined,
    start: (id: string, height: number) => setSource({ id, height }),
    hover: (next: Target | undefined) => {
      if (target?.id !== next?.id || target?.position !== next?.position) setTarget(next);
    },
    end: () => {
      setSource(undefined);
      setTarget(undefined);
    },
  };
};

export const TreeMovePreview = createContext<ReturnType<typeof useTreeMovePreview>>(null);
