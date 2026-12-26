import type { StackProps } from "@chakra-ui/react";
import { Box, Stack } from "@chakra-ui/react";
import {
  Component,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type DragEvent as ReactDragEvent,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { ListRow } from "../list-row/list-row";
import { computeTreePaddingLeft } from "../list-row/list-row-root-props";
import { carryNativeDrag } from "../primitives/drag-motion";
import { nativeReorderMotion } from "../primitives/reorder-motion";
import type { TreeListLinkComponent, TreeListNavigateEvent, TreeListNode } from "./tree-list.types";
import {
  acceptOutsideDrops,
  readDraggedTreeNodeId,
  TreeListDropOutsideContext,
  writeDraggedTreeNodeId,
} from "./tree-list-drag";
import { TreeListInlineInputRow } from "./tree-list-inline-input";
import { hasExpandableChildren, isActiveNode, isInList, isNavigableNode } from "./tree-list-model";
import { TreeMovePreview } from "./tree-list-move-preview";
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

// Each row only depends on its own selection and expansion. The tree creates new
// event handlers on navigation, so dispatch through the latest props even when a row is reused.
export class TreeListNodeRow extends Component<TreeListNodeRowProps> {
  private focus: FocusEventHandler<HTMLElement> = (event) => this.props.onFocus?.(event);
  private navigate: NonNullable<TreeListNodeRowProps["onNavigate"]> = (event) => this.props.onNavigate?.(event);
  private toggle = (id: string) => this.props.onToggleNode?.(id);
  private move: NonNullable<TreeListNodeRowProps["onMoveNode"]> = (...args) => this.props.onMoveNode?.(...args);

  shouldComponentUpdate(next: TreeListNodeRowProps) {
    const current = this.props;
    const id = current.node.id;
    return (
      current.node !== next.node ||
      current.sectionId !== next.sectionId ||
      current.level !== next.level ||
      current.rowVariant !== next.rowVariant ||
      current.nodeGap !== next.nodeGap ||
      current.linkComponent !== next.linkComponent ||
      current.tabIndex !== next.tabIndex ||
      isActiveNode(id, current.activeNodeId) !== isActiveNode(id, next.activeNodeId) ||
      isInList(id, current.expandedNodeIds) !== isInList(id, next.expandedNodeIds) ||
      Boolean(current.onNavigate) !== Boolean(next.onNavigate) ||
      Boolean(current.onMoveNode) !== Boolean(next.onMoveNode)
    );
  }

  render() {
    const { onNavigate, onMoveNode } = this.props;
    return (
      <NodeRow
        {...this.props}
        onFocus={this.focus}
        onToggleNode={this.toggle}
        onNavigate={onNavigate && this.navigate}
        onMoveNode={onMoveNode && this.move}
      />
    );
  }
}

const NodeRow = (props: TreeListNodeRowProps) => {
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
  const preview = useContext(TreeMovePreview);
  const dropPosition = preview?.target?.id === node.id ? preview.target.position : undefined;
  const selection = useContext(TreeListSelectionContext);
  const move = useContext(TreeListMoveContext);
  const dropOutside = useContext(TreeListDropOutsideContext);
  const rowRef = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);
  const stopOutsideDrops = useRef<() => void>(undefined);
  useEffect(() => () => stopOutsideDrops.current?.(), []);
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
    const source = event.currentTarget;
    const list = source.closest("[role=listbox]")?.parentElement;
    preview?.start(node.id, source.offsetHeight);
    carryNativeDrag({
      dataTransfer: event.dataTransfer,
      clientX: event.clientX,
      clientY: event.clientY,
      source,
      axis: "y",
      canLeave: Boolean(dropOutside),
      id: node.id,
      list,
    });
    writeDraggedTreeNodeId(event.dataTransfer, node.id);
    event.dataTransfer.effectAllowed = "move";
    stopOutsideDrops.current?.();
    stopOutsideDrops.current =
      onMoveNode && dropOutside
        ? acceptOutsideDrops(event.currentTarget.ownerDocument, node.id, dropOutside)
        : undefined;
  };

  const handleDragEnd = (event: ReactDragEvent<HTMLElement>) => {
    stopOutsideDrops.current?.();
    stopOutsideDrops.current = undefined;
    // Frames such as extension pages swallow drag events, so a release over one only shows up here. Escape over a
    // frame looks the same, which is the one case a cancelled drag still opens the row.
    if (!dropOutside || event.dataTransfer.dropEffect !== "none") return;
    const hit = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (hit?.tagName === "IFRAME") dropOutside(node.id, { x: event.clientX, y: event.clientY });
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
    if (!node.canDrop) return preview?.hover(undefined);
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    preview?.hover({ id: node.id, position: positionAt(event) });
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.stopPropagation();
    if (!node.canDrop) return;
    event.preventDefault();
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
    pl: computeTreePaddingLeft(level, hasChildren),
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
      draggable={Boolean(onMoveNode && node.canDrag)}
      onDragStart={node.canDrag ? handleDragStart : undefined}
      onDragEnd={onMoveNode && node.canDrag && dropOutside ? handleDragEnd : undefined}
      onDragOver={onMoveNode ? handleDragOver : undefined}
      onDrop={onMoveNode ? handleDrop : undefined}
      onDragLeave={(event) => {
        if (
          dropPosition &&
          (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
        )
          preview?.hover(undefined);
      }}
    >
      <MoveContent id={node.id}>{row}</MoveContent>
    </Stack>
  );
};

export const MoveContent = ({ id, children }: { id: string; children: React.ReactNode }) => {
  const preview = useContext(TreeMovePreview);
  if (!preview) return children;
  const active = Boolean(preview.source);
  return (
    <Box
      position="relative"
      data-reorder-item={id}
      data-tree-preview={active ? "" : undefined}
      layerStyle={preview.target?.id === id && preview.target.position === "inside" ? "dropTarget" : undefined}
      {...nativeReorderMotion(preview.offsets.get(id) ?? 0, preview.source === id, active)}
    >
      {children}
    </Box>
  );
};
