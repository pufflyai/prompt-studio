import type { StackProps } from "@chakra-ui/react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { TreeListLinkComponent, TreeListNavigateEvent } from "./tree-list.types";
import { TreeListGroupHeader } from "./tree-list-group-header";
import type { VirtualRow } from "./tree-list-model";
import { MoveContent, TreeListNodeRow } from "./tree-list-node-row";
import { TreeListPageBoundary } from "./tree-list-page-boundary";
import { TreeListSectionHeader } from "./tree-list-section-header";

type TreeListRowVariant = "compact" | "tree";

interface TreeListRowProps {
  row: VirtualRow;
  expandedNodeIds: string[];
  activeNodeId?: string | string[] | null;
  focusRowId?: string;
  rowVariant: TreeListRowVariant;
  nodeGap: StackProps["gap"];
  linkComponent?: TreeListLinkComponent;
  onRowFocus: (rowId: string) => void;
  onNavigate?: (event: TreeListNavigateEvent) => void;
  onToggleSection?: (sectionId: string) => void;
  onToggleNode?: (nodeId: string) => void;
  onSectionContextMenu?: (event: ReactMouseEvent<HTMLElement>, sectionId: string) => void;
  onMoveNode?: (sourceNodeId: string, targetNodeId?: string, position?: "before" | "after" | "inside") => void;
}

export const TreeListRow = (props: TreeListRowProps) => {
  const {
    row,
    expandedNodeIds,
    activeNodeId,
    focusRowId,
    rowVariant,
    nodeGap,
    linkComponent,
    onRowFocus,
    onNavigate,
    onToggleSection,
    onToggleNode,
    onSectionContextMenu,
    onMoveNode,
  } = props;

  if (row.kind === "section-header") {
    return (
      <MoveContent id={row.key}>
        <TreeListSectionHeader
          section={row.section}
          collapsible={row.collapsible}
          expanded={row.expanded}
          focusId={row.key}
          tabIndex={row.key === focusRowId ? 0 : -1}
          onFocus={() => onRowFocus(row.key)}
          onToggle={() => onToggleSection?.(row.sectionId)}
          onContextMenu={onSectionContextMenu}
        />
      </MoveContent>
    );
  }

  if (row.kind === "group-header")
    return (
      <MoveContent id={row.node.id}>
        <TreeListGroupHeader node={row.node} />
      </MoveContent>
    );
  if (row.kind === "section-empty") return <MoveContent id={row.key}>{row.emptyState}</MoveContent>;
  if (row.kind === "continuation")
    return (
      <MoveContent id={row.key}>
        <TreeListPageBoundary pagination={row.pagination} />
      </MoveContent>
    );

  return (
    <TreeListNodeRow
      sectionId={row.sectionId}
      node={row.node}
      level={row.visualLevel ?? row.level}
      expandedNodeIds={expandedNodeIds}
      activeNodeId={activeNodeId}
      rowVariant={rowVariant}
      nodeGap={nodeGap}
      linkComponent={linkComponent}
      tabIndex={row.node.id === focusRowId ? 0 : -1}
      onFocus={() => onRowFocus(row.node.id)}
      onNavigate={onNavigate}
      onToggleNode={onToggleNode}
      onMoveNode={onMoveNode}
    />
  );
};
