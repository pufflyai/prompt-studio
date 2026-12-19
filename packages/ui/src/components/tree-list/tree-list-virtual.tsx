import { Box } from "@chakra-ui/react";
import { Component, type ComponentProps, type ReactNode, type RefObject, useContext, useLayoutEffect } from "react";
import { shallow } from "zustand/shallow";
import { useVirtualizer } from "@/utils/use-virtualizer";
import type { TreeListProps } from "./tree-list";
import type { TreeListDropIndicator } from "./tree-list-drop-indicator";
import { isActiveNode, type VirtualRow } from "./tree-list-model";
import { toSectionDragId } from "./tree-list-reorder";
import { TreeListRow } from "./tree-list-row";
import { TreeListSelectionContext } from "./tree-list-selection-context";
import { DropLine, SectionGap, SortableHost } from "./tree-list-sortable-host";
import { useTreeListKeyboardNavigation } from "./use-tree-list-keyboard-navigation";

const VIRTUAL_ROW_ESTIMATE = 32;
const VIRTUAL_ROW_OVERSCAN = 4;

interface VirtualTreeListProps extends TreeListProps {
  rows: VirtualRow[];
  scrollRef: RefObject<HTMLDivElement | null>;
  sortable?: boolean;
  indicator?: TreeListDropIndicator | null;
}

const VirtualRowContent = (props: {
  sortable: boolean;
  row: VirtualRow;
  indicator: TreeListDropIndicator | null;
  children: ReactNode;
}) => {
  const { sortable, row, indicator, children } = props;
  if (!sortable || row.kind === "group-header" || row.kind === "section-empty" || row.kind === "continuation")
    return children;
  if (row.kind === "node" && row.level > 0)
    return (
      <Box position="relative" minW="0">
        {children}
        {indicator?.lineId === row.node.id ? <DropLine edge={indicator.edge} /> : null}
      </Box>
    );
  const id = row.kind === "node" ? row.node.id : toSectionDragId(row.sectionId);
  const disabled = row.kind === "node" ? row.node.canReorder === false : row.section.canReorder === false;
  return (
    <SortableHost
      id={id}
      disabled={disabled}
      indicator={indicator}
      handle="self"
      liftedBg="bg.hover"
      highlighted={row.kind === "section-header" && indicator?.groupId === row.sectionId}
    >
      {() => children}
    </SortableHost>
  );
};

interface VirtualContentProps extends ComponentProps<typeof TreeListRow> {
  sortable: boolean;
  indicator: TreeListDropIndicator | null;
}

interface VirtualTreeListRowProps extends VirtualContentProps {
  index: number;
  start: number;
  measure: (element: HTMLDivElement | null) => void;
  resize: (index: number, size: number) => void;
  padding: TreeListProps["nodeGap"];
  sectionGap: TreeListProps["sectionGap"];
  nextSectionId?: string;
}

const rowStateChanged = (current: VirtualContentProps, next: VirtualContentProps) => {
  const { row } = current;
  if (row.kind === "section-header") return (row.key === current.focusRowId) !== (row.key === next.focusRowId);
  if (row.kind !== "node") return false;
  const id = row.node.id;
  return (
    (id === current.focusRowId) !== (id === next.focusRowId) ||
    isActiveNode(id, current.activeNodeId) !== isActiveNode(id, next.activeNodeId) ||
    current.expandedNodeIds.includes(id) !== next.expandedNodeIds.includes(id)
  );
};

const contentChanged = (current: VirtualContentProps, next: VirtualContentProps) =>
  !shallow(current.row, next.row) ||
  rowStateChanged(current, next) ||
  current.sortable !== next.sortable ||
  current.indicator !== next.indicator ||
  current.nodeGap !== next.nodeGap ||
  current.rowVariant !== next.rowVariant ||
  current.linkComponent !== next.linkComponent ||
  Boolean(current.onNavigate) !== Boolean(next.onNavigate) ||
  Boolean(current.onMoveNode) !== Boolean(next.onMoveNode) ||
  Boolean(current.onSectionContextMenu) !== Boolean(next.onSectionContextMenu);

// Collapsing a group moves later boxes without changing their content.
class VirtualRowBody extends Component<VirtualContentProps> {
  shouldComponentUpdate(next: VirtualContentProps) {
    return contentChanged(this.props, next);
  }

  render() {
    const { sortable, indicator, ...content } = this.props;
    return (
      <VirtualRowContent sortable={sortable} row={content.row} indicator={indicator}>
        <TreeListRow {...content} />
      </VirtualRowContent>
    );
  }
}

// Compare the fields of rebuilt row descriptors before rendering the measured
// box or drag host. Forward events through current props even when reusing the row.
class VirtualTreeListRow extends Component<VirtualTreeListRowProps> {
  private element: HTMLDivElement | null = null;
  private measure = (element: HTMLDivElement | null) => {
    this.element = element;
    this.props.measure(element);
  };

  componentDidUpdate(previous: VirtualTreeListRowProps) {
    // When the section gap moves to another row, its cached height is wrong until ResizeObserver runs.
    const { row, nextSectionId, index, resize } = this.props;
    const hadGap = previous.row.sectionId !== previous.nextSectionId;
    if (hadGap === (row.sectionId !== nextSectionId)) return;
    const height = this.element?.offsetHeight;
    if (height) resize(index, height);
  }

  private focus = (id: string) => this.props.onRowFocus(id);
  private navigate: NonNullable<TreeListProps["onNavigate"]> = (event) => this.props.onNavigate?.(event);
  private toggleSection = (id: string) => this.props.onToggleSection?.(id);
  private toggleNode = (id: string) => this.props.onToggleNode?.(id);
  private menu: NonNullable<TreeListProps["onSectionContextMenu"]> = (...args) =>
    this.props.onSectionContextMenu?.(...args);
  private move: NonNullable<TreeListProps["onMoveNode"]> = (...args) => this.props.onMoveNode?.(...args);

  shouldComponentUpdate(next: VirtualTreeListRowProps) {
    const current = this.props;
    return (
      current.index !== next.index ||
      current.start !== next.start ||
      current.measure !== next.measure ||
      current.resize !== next.resize ||
      current.padding !== next.padding ||
      current.sectionGap !== next.sectionGap ||
      current.nextSectionId !== next.nextSectionId ||
      contentChanged(current, next)
    );
  }

  render() {
    const { index, start, measure, resize, sortable, indicator, padding, sectionGap, nextSectionId, ...content } =
      this.props;
    const { row, onNavigate, onSectionContextMenu, onMoveNode } = content;
    return (
      <Box
        ref={this.measure}
        data-index={index}
        data-tree-list-row={row.kind}
        position="absolute"
        top="0"
        left="0"
        w="full"
        pb={padding}
        style={{ transform: `translateY(${start}px)` }}
      >
        <VirtualRowBody
          sortable={sortable}
          indicator={indicator}
          {...content}
          onRowFocus={this.focus}
          onNavigate={onNavigate && this.navigate}
          onToggleSection={this.toggleSection}
          onToggleNode={this.toggleNode}
          onSectionContextMenu={onSectionContextMenu && this.menu}
          onMoveNode={onMoveNode && this.move}
        />
        {sortable && row.sectionId !== nextSectionId ? (
          <SectionGap sectionId={row.sectionId} nextSectionId={nextSectionId} gap={sectionGap} indicator={indicator} />
        ) : null}
      </Box>
    );
  }
}

export const VirtualTreeList = (props: VirtualTreeListProps) => {
  const selection = useContext(TreeListSelectionContext);
  const {
    rows,
    expandedNodeIds = [],
    activeNodeId,
    rowVariant = "tree",
    nodeGap = "0",
    linkComponent,
    onNavigate,
    onToggleSection,
    onToggleNode,
    onSectionContextMenu,
    onMoveNode,
    scrollRef,
    sortable = false,
    indicator = null,
    sectionGap = "0",
  } = props;

  const { virtualizer, virtualItems, totalSize } = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => VIRTUAL_ROW_ESTIMATE,
    overscan: VIRTUAL_ROW_OVERSCAN,
    getItemKey: (index) => rows[index]?.key ?? index,
  });
  const keyboard = useTreeListKeyboardNavigation({
    rows,
    activeNodeId,
    expandedNodeIds,
    onToggleNode,
    onToggleSection,
    scrollToRow: (index) => virtualizer.scrollToIndex(index, { align: "auto" }),
  });
  const editingRow = rows.findIndex((row) =>
    row.kind === "section-header"
      ? Boolean(row.section.inlineInput)
      : row.kind === "node" && Boolean(row.node.inlineInput),
  );
  useLayoutEffect(() => {
    if (editingRow >= 0) virtualizer.scrollToIndex(editingRow, { align: "auto" });
  }, [editingRow, virtualizer]);

  return (
    <Box
      ref={keyboard.rootRef}
      data-tree-list-virtual=""
      role="listbox"
      aria-multiselectable={Boolean(selection) || undefined}
      w="full"
      minW="0"
      maxW="full"
      position="relative"
      style={{ height: totalSize }}
      onKeyDown={keyboard.handleKeyDown}
      onKeyDownCapture={keyboard.handleKeyDownCapture}
    >
      {virtualItems.map((virtualItem) => {
        const row = rows[virtualItem.index];
        if (!row) return null;
        const nextRow = rows[virtualItem.index + 1];
        const endsSection = row.sectionId !== nextRow?.sectionId;
        const startsNextGroup = nextRow?.kind === "group-header" && row.kind !== "section-header";
        const rowGap = endsSection || startsNextGroup ? sectionGap : nodeGap;

        return (
          <VirtualTreeListRow
            key={virtualItem.key}
            measure={virtualizer.measureElement}
            resize={virtualizer.resizeItem}
            index={virtualItem.index}
            start={virtualItem.start}
            padding={!nextRow || (sortable && endsSection) ? "0" : rowGap}
            sortable={sortable}
            indicator={indicator}
            sectionGap={sectionGap}
            nextSectionId={nextRow?.sectionId}
            row={row}
            expandedNodeIds={expandedNodeIds}
            activeNodeId={activeNodeId}
            focusRowId={keyboard.focusRowId}
            rowVariant={rowVariant}
            nodeGap={nodeGap}
            linkComponent={linkComponent}
            onRowFocus={keyboard.onRowFocus}
            onNavigate={onNavigate}
            onToggleSection={onToggleSection}
            onToggleNode={onToggleNode}
            onSectionContextMenu={onSectionContextMenu}
            onMoveNode={onMoveNode}
          />
        );
      })}
    </Box>
  );
};
