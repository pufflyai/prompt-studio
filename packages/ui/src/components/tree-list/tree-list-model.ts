import { findTypeaheadMatch, ROVING_PAGE_SIZE } from "@/utils/roving-focus";
import type { TreeListNode, TreeListSection } from "./tree-list.types";
import type { TreeListPagination } from "./tree-list-page-boundary";

export const isInList = (id: string, values: string[]) => values.includes(id);

export const isActiveNode = (id: string, activeNodeId?: string | string[] | null) =>
  Array.isArray(activeNodeId) ? activeNodeId.includes(id) : activeNodeId === id;

export const isNavigableNode = (node: TreeListNode) => node.isNavigable || node.navigationIntent !== undefined;

export const getNodeChildren = (node: TreeListNode) => (node.children as TreeListNode[] | undefined) ?? [];

const hasRowContent = (value: unknown) => value !== undefined && value !== null && value !== false;

/** A structural root group uses the same heading as a section, without becoming a selectable resource. */
export const isFixedTreeListGroup = (node: TreeListNode, level: number) =>
  level === 0 &&
  node.collapsible === false &&
  typeof node.label === "string" &&
  !isNavigableNode(node) &&
  !node.href &&
  !node.onActivate &&
  !node.inlineInput &&
  !node.disabled &&
  !node.rowVariant &&
  !hasRowContent(node.icon) &&
  !hasRowContent(node.description) &&
  !hasRowContent(node.indicator) &&
  !hasRowContent(node.startContent) &&
  !hasRowContent(node.endContent) &&
  !hasRowContent(node.tooltip) &&
  !node.tone &&
  !node.actions?.length &&
  !node.menuItems?.length &&
  !node.contextMenuItems?.length &&
  !node.showContextMenuTrigger &&
  !node.canDrag &&
  !node.canDrop &&
  (node.children !== undefined || Boolean(node.pagination));

export const hasExpandableChildren = (node: TreeListNode) =>
  node.collapsible !== false &&
  (getNodeChildren(node).length > 0 || node.isContainer === true || Boolean(node.pagination));

export const isNodeExpanded = (node: TreeListNode, expandedNodeIds: string[]) =>
  node.collapsible === false || isInList(node.id, expandedNodeIds);

export type VirtualRow =
  | {
      kind: "section-header";
      key: string;
      sectionId: string;
      section: TreeListSection;
      collapsible: boolean;
      expanded: boolean;
    }
  | { kind: "group-header"; key: string; sectionId: string; node: TreeListNode }
  | {
      kind: "node";
      key: string;
      sectionId: string;
      node: TreeListNode;
      level: number;
      visualLevel?: number;
      parentNodeId?: string;
    }
  | { kind: "section-empty"; key: string; sectionId: string; emptyState: TreeListSection["emptyState"] }
  | { kind: "continuation"; key: string; sectionId: string; pagination: TreeListPagination };

export type VirtualNodeRow = Extract<VirtualRow, { kind: "node" }>;
export type VirtualSectionHeaderRow = Extract<VirtualRow, { kind: "section-header" }>;

/** Rows the keyboard can land on: enabled nodes and collapsible section headers. */
export type FocusableRow = VirtualNodeRow | VirtualSectionHeaderRow;

const appendVisibleNodeRows = (input: {
  rows: VirtualRow[];
  sectionId: string;
  nodes: TreeListNode[];
  expandedNodeIds: string[];
  level: number;
  visualLevel?: number;
  parentNodeId?: string;
}) => {
  const { rows, sectionId, nodes, expandedNodeIds, level, visualLevel = level, parentNodeId } = input;

  for (const node of nodes) {
    const group = isFixedTreeListGroup(node, level);
    if (group) rows.push({ kind: "group-header", key: `${sectionId}:${node.id}`, sectionId, node });
    else
      rows.push({
        kind: "node",
        key: `${sectionId}:${node.id}`,
        sectionId,
        node,
        level,
        ...(visualLevel !== level ? { visualLevel } : {}),
        parentNodeId,
      });

    const children = getNodeChildren(node);
    if (!isNodeExpanded(node, expandedNodeIds)) continue;

    appendVisibleNodeRows({
      rows,
      sectionId,
      nodes: children,
      expandedNodeIds,
      level: level + 1,
      visualLevel: group ? visualLevel : visualLevel + 1,
      parentNodeId: node.id,
    });
    if (node.pagination)
      rows.push({ kind: "continuation", key: `page:node:${node.id}`, sectionId, pagination: node.pagination });
  }
};

export const buildVirtualRows = (
  sections: TreeListSection[],
  expandedSectionIds: string[],
  expandedNodeIds: string[],
) => {
  const rows: VirtualRow[] = [];
  for (const section of sections) {
    const collapsible = section.collapsible !== false && section.label !== undefined;
    const expanded = collapsible ? isInList(section.id, expandedSectionIds) : true;
    if (section.label) {
      rows.push({
        kind: "section-header",
        key: `header:${section.id}`,
        sectionId: section.id,
        section,
        collapsible,
        expanded,
      });
    }
    if (!expanded) continue;
    if (section.nodes.length === 0) {
      if (section.emptyState) {
        rows.push({
          kind: "section-empty",
          key: `empty:${section.id}`,
          sectionId: section.id,
          emptyState: section.emptyState,
        });
      }
    }
    appendVisibleNodeRows({ rows, sectionId: section.id, nodes: section.nodes, expandedNodeIds, level: 0 });
    if (section.pagination)
      rows.push({
        kind: "continuation",
        key: `page:section:${section.id}`,
        sectionId: section.id,
        pagination: section.pagination,
      });
  }
  return rows;
};

/** Stable id used to track keyboard focus across renders. */
export const getRowFocusId = (row: FocusableRow) => (row.kind === "node" ? row.node.id : row.key);

export const isFocusableRow = (row: VirtualRow): row is FocusableRow => {
  if (row.kind === "node") return row.node.disabled !== true;
  return row.kind === "section-header" && row.collapsible;
};

export const getFocusableRows = (rows: VirtualRow[]) => rows.filter(isFocusableRow);

/** Text type-ahead matches: a node's string label or a section's label. */
const rowLabel = (row: FocusableRow) => {
  if (row.kind === "node") return typeof row.node.label === "string" ? row.node.label : undefined;
  return row.section.label;
};

/** The next visible row whose label starts with a type-ahead query. */
export const findTreeListTypeaheadRow = (rows: VirtualRow[], focusedRowId: string | undefined, query: string) => {
  const focusable = getFocusableRows(rows);
  const current = focusable.findIndex((row) => getRowFocusId(row) === focusedRowId);
  const match = findTypeaheadMatch(focusable.map(rowLabel), query, current);
  return match === undefined ? undefined : getRowFocusId(focusable[match]!);
};

export const resolveTreeListFocusRowId = (
  focusedRowId: string | undefined,
  activeNodeId: string | string[] | null | undefined,
  rows: VirtualRow[],
) => {
  const focusableRows = getFocusableRows(rows);
  const focusableIds = new Set(focusableRows.map(getRowFocusId));
  if (focusedRowId && focusableIds.has(focusedRowId)) return focusedRowId;

  const activeIds = activeNodeId ? [activeNodeId].flat() : [];
  const activeId = activeIds.find((id) => focusableIds.has(id));
  if (activeId) return activeId;

  const firstRow = focusableRows[0];
  return firstRow ? getRowFocusId(firstRow) : undefined;
};

const resolveSectionHeaderNavigation = (input: {
  row: VirtualSectionHeaderRow;
  focusableRows: FocusableRow[];
  currentIndex: number;
  key: string;
}) => {
  const { row, focusableRows, currentIndex, key } = input;

  if (key === "Enter" || key === " ") return { type: "toggle-section" as const, sectionId: row.sectionId };

  if (key === "ArrowRight") {
    if (!row.expanded) return { type: "toggle-section" as const, sectionId: row.sectionId };

    const nextRow = focusableRows[currentIndex + 1];
    if (nextRow?.kind === "node" && nextRow.sectionId === row.sectionId) {
      return { type: "focus" as const, rowId: nextRow.node.id };
    }
    return null;
  }

  if (key === "ArrowLeft" && row.expanded) return { type: "toggle-section" as const, sectionId: row.sectionId };

  return null;
};

const resolveNodeNavigation = (input: {
  row: VirtualNodeRow;
  focusableRows: FocusableRow[];
  currentIndex: number;
  expandedNodeIds: string[];
  key: string;
}) => {
  const { row, focusableRows, currentIndex, expandedNodeIds, key } = input;
  const expanded = isNodeExpanded(row.node, expandedNodeIds);
  const expandable = hasExpandableChildren(row.node);

  if (key === "ArrowRight") {
    if (!expandable && row.node.collapsible !== false) return null;
    if (!expanded) return { type: "toggle-node" as const, nodeId: row.node.id };

    const nextRow = focusableRows[currentIndex + 1];
    if (nextRow?.kind === "node" && nextRow.parentNodeId === row.node.id) {
      return { type: "focus" as const, rowId: nextRow.node.id };
    }
    return null;
  }

  if (key === "ArrowLeft") {
    if (expandable && expanded) return { type: "toggle-node" as const, nodeId: row.node.id };
    if (row.parentNodeId && focusableRows.some((parent) => getRowFocusId(parent) === row.parentNodeId))
      return { type: "focus" as const, rowId: row.parentNodeId };
  }

  return null;
};

export const resolveTreeListKeyboardNavigation = (input: {
  rows: VirtualRow[];
  focusedRowId: string | undefined;
  activeNodeId?: string | string[] | null;
  expandedNodeIds: string[];
  key: string;
  /** In a right-to-left layout, Left opens and enters a branch and Right closes or leaves it. */
  dir?: "ltr" | "rtl";
}) => {
  const { rows, focusedRowId, activeNodeId, expandedNodeIds, dir } = input;
  const mirrored: Record<string, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };
  const key = dir === "rtl" ? (mirrored[input.key] ?? input.key) : input.key;
  const focusableRows = getFocusableRows(rows);
  if (focusableRows.length === 0) return null;

  const resolvedFocusRowId = resolveTreeListFocusRowId(focusedRowId, activeNodeId, rows);
  const currentIndex = Math.max(
    0,
    focusableRows.findIndex((row) => getRowFocusId(row) === resolvedFocusRowId),
  );
  const currentRow = focusableRows[currentIndex];
  if (!currentRow) return null;

  const focusByIndex = (index: number) => {
    const clamped = Math.min(Math.max(index, 0), focusableRows.length - 1);
    return { type: "focus" as const, rowId: getRowFocusId(focusableRows[clamped]!) };
  };

  if (key === "ArrowDown") return focusByIndex(currentIndex + 1);
  if (key === "ArrowUp") return focusByIndex(currentIndex - 1);
  if (key === "Home") return focusByIndex(0);
  if (key === "End") return focusByIndex(focusableRows.length - 1);
  if (key === "PageDown") return focusByIndex(currentIndex + ROVING_PAGE_SIZE);
  if (key === "PageUp") return focusByIndex(currentIndex - ROVING_PAGE_SIZE);

  if (currentRow.kind === "section-header") {
    return resolveSectionHeaderNavigation({ row: currentRow, focusableRows, currentIndex, key });
  }

  return resolveNodeNavigation({ row: currentRow, focusableRows, currentIndex, expandedNodeIds, key });
};
