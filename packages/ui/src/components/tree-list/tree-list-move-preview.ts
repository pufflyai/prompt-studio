import { createContext, useState } from "react";
import type { TreeListProps } from "./tree-list";
import { buildVirtualRows, type VirtualNodeRow } from "./tree-list-model";

type Target = { id: string; position: "before" | "after" | "inside" };

const previewSelection = (
  rows: VirtualNodeRow[],
  moving: Set<string>,
  height: number,
  target: Target,
  offsets: Map<string, number>,
) => {
  const to = rows.findIndex((row) => row.node.id === target.id);
  if (to < 0) return;
  let slot = to;
  if (target.position !== "before") {
    slot++;
    while (slot < rows.length && rows[slot].level > rows[to].level) slot++;
  }

  // The browser carries the grabbed row. Place its selected companions
  // in tree order and leave their entire block free at the destination.
  const lifted = rows.filter((row) => moving.has(row.node.id));
  const remaining = rows.filter((row) => !moving.has(row.node.id));
  const insertion = rows.slice(0, slot).filter((row) => !moving.has(row.node.id)).length;
  const projected = [...remaining.slice(0, insertion), ...lifted, ...remaining.slice(insertion)];
  const original = new Map(rows.map((row, index) => [row.node.id, index]));
  for (const [index, row] of projected.entries())
    offsets.set(row.node.id, (index - original.get(row.node.id)!) * height);
};

export const treeMoveLayout = (tree: TreeListProps, source?: { id: string; height: number }, target?: Target) => {
  const offsets = new Map<string, number>();
  if (!source) return { expandedNodeIds: tree.expandedNodeIds, offsets };
  // Only fold the grabbed row. A selected ancestor must stay open so the
  // native drag source remains mounted to receive dragend, including Escape.
  const expandedNodeIds = tree.expandedNodeIds?.filter((id) => id !== source.id);
  if (!target) return { expandedNodeIds, offsets };
  const selected = tree.moveSelection ? [tree.activeNodeId ?? []].flat() : [];
  const moving = new Set(selected.includes(source.id) ? selected : [source.id]);
  // Keep fixed headings in their own slots. Only displace rows in a
  // contiguous run of siblings and descendants without a heading between them.
  const all = buildVirtualRows(tree.sections, tree.expandedSectionIds ?? [], expandedNodeIds ?? []);
  const index = all.findIndex((row) => row.kind === "node" && row.node.id === source.id);
  if (index < 0) return { expandedNodeIds, offsets };
  let start = index;
  let end = index + 1;
  while (all[start - 1]?.kind === "node") start--;
  while (all[end]?.kind === "node") end++;
  const rows = all.slice(start, end) as VirtualNodeRow[];
  for (const row of rows) {
    if (row.parentNodeId && moving.has(row.parentNodeId)) moving.add(row.node.id);
  }
  if (!moving.has(target.id)) previewSelection(rows, moving, source.height, target, offsets);
  return { expandedNodeIds, offsets };
};

export const useTreeMovePreview = (tree: TreeListProps) => {
  const [source, setSource] = useState<{ id: string; height: number }>();
  const [target, setTarget] = useState<Target>();
  if (!tree.onMoveNode) return null;
  return {
    ...treeMoveLayout(tree, source, target),
    source: source?.id,
    target,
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
