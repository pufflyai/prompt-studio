import type { StackProps } from "@chakra-ui/react";
import { Stack } from "@chakra-ui/react";
import {
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type DragEvent as ReactDragEvent,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ListRow } from "../list-row/list-row";
import { DropIndicator } from "../primitives/drop-indicator";
import type { TreeListLinkComponent, TreeListNavigateEvent, TreeListNode } from "./tree-list.types";
import { readDraggedTreeNodeId, writeDraggedTreeNodeId } from "./tree-list-drag";
import { TreeListInlineInputRow } from "./tree-list-inline-input";
import { hasExpandableChildren, isActiveNode, isInList, isNavigableNode } from "./tree-list-model";
import { TreeListMoveContext, TreeListSelectionContext } from "./tree-list-selection-context";

type TreeListRowVariant = "compact" | "tree";

interface TreeListNodeRowProps {
  sectionId: string;
  node: TreeListNode;
  level: number;
  expandedNodeIds: string[];
  activeNodeId?: string | string[] | null;
  rowVariant: TreeListRowVariant;
  nodeGap: StackProps["gap"];
  linkComponent?: TreeListLinkComponent;
  tabIndex?: number;
  onFocus?: FocusEventHandler<HTMLElement>;
  onNavigate?: (event: TreeListNavigateEvent) => void;
  onToggleNode?: (nodeId: string) => void;
  onMoveNode?: (sourceNodeId: string, targetNodeId?: string, position?: "before" | "after" | "inside") => void;
}

export const TreeListNodeRow = (props: TreeListNodeRowProps) => {
  const {
    sectionId,
    node,
    level,
    expandedNodeIds,
    activeNodeId,
    rowVariant,
    nodeGap,
    linkComponent: LinkComponent,
    tabIndex,
    onFocus,
    onNavigate,
    onToggleNode,
    onMoveNode,
  } = props;
  const [dropPosition, setDropPosition] = useState<"before" | "after" | "inside" | null>(null);
  const selection = useContext(TreeListSelectionContext);
  const move = useContext(TreeListMoveContext);
  const rowRef = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (node.inlineInput || !restoreFocus.current) return;
    restoreFocus.current = false;
    const row = rowRef.current;
    if (row && row.ownerDocument.activeElement === row.ownerDocument.body) row.focus();
  }, [node.inlineInput]);

  if (node.inlineInput) {
    return (
      <TreeListInlineInputRow
        input={node.inlineInput}
        icon={node.icon}
        level={level}
        onEscape={() => {
          restoreFocus.current = true;
        }}
        onCommitStart={() => {
          restoreFocus.current = true;
        }}
      />
    );
  }

  const hasChildren = hasExpandableChildren(node);
  const expanded = hasChildren && isInList(node.id, expandedNodeIds);
  const isActive = isActiveNode(node.id, activeNodeId);
  const isDisabled = node.disabled === true;
  const isNavigable = isNavigableNode(node);
  const canLink = Boolean(LinkComponent && node.href && isNavigable && !hasChildren && !isDisabled);
  // A page with children gets its own chevron: expanding it must not open the page again.
  const opensPage = isNavigable && Boolean(onNavigate);

  const handleActivate = () => {
    if (isDisabled) return;
    if (opensPage) {
      if (hasChildren) onToggleNode?.(node.id);
      onNavigate?.({ sectionId, nodeId: node.id, node, intent: node.navigationIntent });
      return;
    }
    if (hasChildren) {
      onToggleNode?.(node.id);
      return;
    }
    node.onActivate?.();
  };

  const handleDragStart = (event: ReactDragEvent<HTMLElement>) => {
    writeDraggedTreeNodeId(event.dataTransfer, node.id);
    event.dataTransfer.effectAllowed = "move";
  };

  const positionAt = (event: ReactDragEvent<HTMLElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - bounds.top) / bounds.height;
    if (hasChildren && fraction > 0.3 && fraction < 0.7) return "inside";
    return event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
  };

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.stopPropagation();
    if (!node.canDrop) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropPosition(positionAt(event));
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.stopPropagation();
    if (!node.canDrop) return;
    event.preventDefault();
    setDropPosition(null);
    const sourceNodeId = readDraggedTreeNodeId(event.dataTransfer);
    if (sourceNodeId && sourceNodeId !== node.id) onMoveNode(sourceNodeId, node.id, positionAt(event));
  };

  const rowItem: TreeListNode = {
    ...node,
    actions: node.actions?.map((action) => ({
      ...action,
      onAction: action.onAction
        ? (context) => action.onAction?.({ sectionId, nodeId: node.id, ...context })
        : undefined,
    })),
  };
  const { inlineInput: _inlineInput, rowVariant: nodeRowVariant, ...listRowItem } = rowItem;

  const rowProps = {
    ...listRowItem,
    depth: level,
    variant: nodeRowVariant ?? rowVariant,
    isSelected: isActive,
    isExpanded: expanded,
    showExpandToggle: hasChildren,
    showClippedLabel: true,
    expandOnClick: !selection && !opensPage,
    tabIndex,
    "data-tree-list-focus-id": node.id,
    "aria-level": level + 1,
    "aria-expanded": hasChildren ? expanded : undefined,
    "data-tree-list-node-id": node.id,
    onFocus,
    onClick: selection
      ? (event: MouseEvent<HTMLElement>) => {
          if (!isDisabled) selection.select(node.id, event);
        }
      : undefined,
    onKeyDown:
      selection || move
        ? (event: KeyboardEvent<HTMLElement>) => {
            if (isDisabled) return;
            move?.(node.id, event);
            if (!event.defaultPrevented) selection?.keyDown(node.id, event);
          }
        : undefined,
    onActivate: handleActivate,
    onToggleExpand: () => onToggleNode?.(node.id),
  };

  const row =
    canLink && LinkComponent && node.href ? (
      <LinkComponent to={node.href}>
        <ListRow {...rowProps} ref={rowRef} asChild />
      </LinkComponent>
    ) : (
      <ListRow {...rowProps} ref={rowRef} />
    );

  return (
    <Stack
      gap={nodeGap}
      w="full"
      minW="0"
      maxW="full"
      position="relative"
      layerStyle={dropPosition === "inside" ? "dropTarget" : undefined}
      draggable={Boolean(onMoveNode && node.canDrag)}
      onDragStart={node.canDrag ? handleDragStart : undefined}
      onDragOver={onMoveNode ? handleDragOver : undefined}
      onDrop={onMoveNode ? handleDrop : undefined}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          setDropPosition(null);
      }}
    >
      {row}
      <NodeDropIndicator position={dropPosition} />
    </Stack>
  );
};

const NodeDropIndicator = (props: { position: "before" | "after" | "inside" | null }) => {
  const { position } = props;
  if (position === "before") {
    return <DropIndicator data-tree-list-drop-indicator={position} top="0" transform="translateY(-50%)" />;
  }
  if (position === "after") {
    return <DropIndicator data-tree-list-drop-indicator={position} bottom="0" transform="translateY(50%)" />;
  }
  return null;
};
