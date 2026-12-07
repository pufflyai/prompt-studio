import type { ComponentProps } from "react";
import type { TreeListNode } from "./tree-list.types";
import type { TreeListDropIndicator } from "./tree-list-drop-indicator";
import { type TreeListGap, treeListGap } from "./tree-list-gap";
import { TreeListGroupHeader } from "./tree-list-group-header";
import { getNodeChildren, isFixedTreeListGroup, isNodeExpanded } from "./tree-list-model";
import { TreeListNodeRow } from "./tree-list-node-row";
import { TreeListPageBoundary } from "./tree-list-page-boundary";
import { TreeListReveal } from "./tree-list-reveal";
import { canStartTreeListDrag, DropLine, SortableHost } from "./tree-list-sortable-host";

interface TreeListNodesProps
  extends Omit<ComponentProps<typeof TreeListNodeRow>, "node" | "level" | "onFocus" | "tabIndex"> {
  nodes: TreeListNode[];
  level?: number;
  visualLevel?: number;
  sectionGap?: TreeListGap;
  focusRowId?: string;
  onRowFocus?: (id: string) => void;
  sortable?: boolean;
  indicator?: TreeListDropIndicator | null;
}

const TreeListNodeBranch = (props: TreeListNodesProps & { node: TreeListNode; gapBefore: TreeListGap }) => {
  const {
    node,
    gapBefore,
    sectionGap,
    nodes: _nodes,
    level = 0,
    visualLevel = level,
    focusRowId,
    onRowFocus,
    sortable,
    indicator = null,
    ...rowProps
  } = props;
  const children = getNodeChildren(node);
  let tabIndex: number | undefined;
  if (focusRowId !== undefined) tabIndex = node.id === focusRowId ? 0 : -1;
  const group = isFixedTreeListGroup(node, level);
  const row = group ? (
    <TreeListGroupHeader node={node} />
  ) : (
    <TreeListNodeRow
      {...rowProps}
      node={node}
      level={visualLevel}
      tabIndex={tabIndex}
      onFocus={() => onRowFocus?.(node.id)}
    />
  );
  const descendants =
    children.length || node.pagination ? (
      <TreeListReveal open={isNodeExpanded(node, rowProps.expandedNodeIds)}>
        <div style={{ paddingBlockStart: treeListGap(rowProps.nodeGap) }}>
          <TreeListNodes
            {...props}
            sectionGap={sectionGap}
            nodes={children}
            level={level + 1}
            visualLevel={group ? visualLevel : visualLevel + 1}
          />
          {node.pagination && isNodeExpanded(node, rowProps.expandedNodeIds) ? (
            <TreeListPageBoundary pagination={node.pagination} />
          ) : null}
        </div>
      </TreeListReveal>
    ) : null;

  if (sortable && level === 0 && !group) {
    return (
      <div style={{ position: "relative", minWidth: 0, marginBlockStart: treeListGap(gapBefore) }}>
        <SortableHost
          id={node.id}
          disabled={node.canReorder === false}
          indicator={indicator?.edge === "after" ? null : indicator}
          handle="child"
          liftedBg="bg.hover"
        >
          {(listeners) => (
            <div
              onPointerDownCapture={(event) => {
                if (canStartTreeListDrag(event.target)) listeners?.onPointerDown?.(event);
              }}
            >
              {row}
            </div>
          )}
        </SortableHost>
        {descendants}
        {indicator?.lineId === node.id && indicator.edge === "after" ? <DropLine edge="after" /> : null}
      </div>
    );
  }
  return (
    <div style={{ position: "relative", minWidth: 0, marginBlockStart: treeListGap(gapBefore) }}>
      {row}
      {descendants}
      {indicator?.lineId === node.id ? <DropLine edge={indicator.edge} /> : null}
    </div>
  );
};

export const TreeListNodes = (props: TreeListNodesProps) => {
  const { nodes, nodeGap, sectionGap = "0", level = 0 } = props;
  return (
    <div className="pstdio-stack" style={{ gap: 0, width: "100%", minWidth: 0 }}>
      {nodes.map((node, index) => {
        const gapBefore = isFixedTreeListGroup(node, level) ? sectionGap : nodeGap;
        return <TreeListNodeBranch key={node.id} {...props} node={node} gapBefore={index === 0 ? "0" : gapBefore} />;
      })}
    </div>
  );
};
