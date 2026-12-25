import { Box, Stack, type StackProps } from "@chakra-ui/react";
import type { ComponentProps } from "react";
import type { TreeListNode } from "./tree-list.types";
import { TreeListGroupHeader } from "./tree-list-group-header";
import { getNodeChildren, isFixedTreeListGroup, isNodeExpanded } from "./tree-list-model";
import { MoveContent, TreeListNodeRow } from "./tree-list-node-row";
import { TreeListPageBoundary } from "./tree-list-page-boundary";
import type { TreeListPreview } from "./tree-list-preview";
import { TreeListReveal } from "./tree-list-reveal";
import { canStartTreeListDrag, isSortableNode, SortableHost } from "./tree-list-sortable-host";

interface TreeListNodesProps
  extends Omit<ComponentProps<typeof TreeListNodeRow>, "node" | "level" | "onFocus" | "tabIndex"> {
  nodes: TreeListNode[];
  level?: number;
  visualLevel?: number;
  sectionGap?: StackProps["gap"];
  focusRowId?: string;
  onRowFocus?: (id: string) => void;
  sortable?: boolean;
  preview?: TreeListPreview;
}

const TreeListNodeBranch = (props: TreeListNodesProps & { node: TreeListNode; gapBefore: StackProps["gap"] }) => {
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
    preview = null,
    ...rowProps
  } = props;
  const children = getNodeChildren(node);
  let tabIndex: number | undefined;
  if (focusRowId !== undefined) tabIndex = node.id === focusRowId ? 0 : -1;
  const group = isFixedTreeListGroup(node, level);
  const row = group ? (
    <MoveContent id={node.id}>
      <TreeListGroupHeader node={node} />
    </MoveContent>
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
        <Box pt={rowProps.nodeGap}>
          <TreeListNodes
            {...props}
            sectionGap={sectionGap}
            nodes={children}
            level={level + 1}
            visualLevel={group ? visualLevel : visualLevel + 1}
          />
          {node.pagination && isNodeExpanded(node, rowProps.expandedNodeIds) ? (
            <MoveContent id={`page:node:${node.id}`}>
              <TreeListPageBoundary pagination={node.pagination} />
            </MoveContent>
          ) : null}
        </Box>
      </TreeListReveal>
    ) : null;

  if (sortable && level === 0 && !group) {
    return (
      <Box position="relative" minW="0" mt={gapBefore}>
        <SortableHost
          id={node.id}
          disabled={!isSortableNode(node, Boolean(rowProps.onMoveNode))}
          preview={preview}
          handle="child"
        >
          {(listeners) => (
            <>
              <Box
                onPointerDownCapture={(event) => {
                  if (canStartTreeListDrag(event.target)) listeners?.onPointerDown?.(event);
                }}
              >
                {row}
              </Box>
              {descendants}
            </>
          )}
        </SortableHost>
      </Box>
    );
  }
  return (
    <Box
      position="relative"
      minW="0"
      mt={gapBefore}
      transform={group && preview?.offset(node.id) ? `translateY(${preview.offset(node.id)}px)` : undefined}
    >
      {row}
      {descendants}
    </Box>
  );
};

export const TreeListNodes = (props: TreeListNodesProps) => {
  const { nodes, nodeGap, sectionGap = "0", level = 0 } = props;
  return (
    <Stack gap="0" w="full" minW="0">
      {nodes.map((node, index) => {
        const gapBefore = isFixedTreeListGroup(node, level) ? sectionGap : nodeGap;
        return <TreeListNodeBranch key={node.id} {...props} node={node} gapBefore={index === 0 ? "0" : gapBefore} />;
      })}
    </Stack>
  );
};
