import { Box } from "@chakra-ui/react";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import {
  Component,
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { shallow } from "zustand/shallow";
import { useVirtualizer } from "@/utils/use-virtualizer";
import { DropPlaceholder } from "../primitives/drag-image";
import type { TreeListProps } from "./tree-list";
import { isActiveNode, type VirtualRow } from "./tree-list-model";
import { TreeMovePreview } from "./tree-list-move-preview";
import { type TreeListPreview, virtualTreePreview } from "./tree-list-preview";
import { toSectionDragId } from "./tree-list-reorder";
import { TreeListRow } from "./tree-list-row";
import { TreeListSelectionContext } from "./tree-list-selection-context";
import { isSortableNode, SectionGap, SortableHost } from "./tree-list-sortable-host";
import { useTreeListKeyboardNavigation } from "./use-tree-list-keyboard-navigation";

const VIRTUAL_ROW_ESTIMATE = 32;
const VIRTUAL_ROW_OVERSCAN = 4;

interface VirtualTreeListProps extends TreeListProps {
  rows: VirtualRow[];
  scrollRef: RefObject<HTMLDivElement | null>;
  sortable?: boolean;
  preview?: TreeListPreview;
  draggedId?: string;
}

const VirtualRowContent = (props: {
  sortable: boolean;
  movable: boolean;
  row: VirtualRow;
  preview: TreeListPreview;
  children: ReactNode;
}) => {
  const { sortable, movable, row, preview, children } = props;
  if (!sortable) return children;
  if (row.kind !== "section-header" && (row.kind !== "node" || row.level > 0)) {
    return preview?.placeholder?.id === row.key ? (
      <>
        {children}
        <DropPlaceholder edge="after" />
      </>
    ) : (
      children
    );
  }
  const id = row.kind === "node" ? row.node.id : toSectionDragId(row.sectionId);
  const disabled = row.kind === "node" ? !isSortableNode(row.node, movable) : row.section.canReorder === false;
  return (
    <SortableHost id={id} disabled={disabled} preview={preview} handle="self">
      {() => children}
    </SortableHost>
  );
};

interface VirtualContentProps extends ComponentProps<typeof TreeListRow> {
  sortable: boolean;
  preview: TreeListPreview;
}

interface VirtualTreeListRowProps extends VirtualContentProps {
  index: number;
  start: number;
  offset: number;
  measure: (element: HTMLDivElement | null) => void;
  resize: (index: number, size: number) => void;
  padding: TreeListProps["nodeGap"];
  sectionGap: TreeListProps["sectionGap"];
  nextSectionId?: string;
  previousSectionId?: string;
  /** The group a drop would move the dragged row into. */
  dropGroupId?: string;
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
  current.preview !== next.preview ||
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
    const { sortable, preview, ...content } = this.props;
    return (
      <VirtualRowContent sortable={sortable} movable={Boolean(content.onMoveNode)} row={content.row} preview={preview}>
        <TreeListRow {...content} />
      </VirtualRowContent>
    );
  }
}

// Compare the fields of rebuilt row descriptors before rendering the measured
// box or drag host. Forward events through current props even when reusing the row.
// Marks a row inside the group a drop would move the dragged row into.
const dropGroupProps = (
  row: VirtualTreeListRowProps["row"],
  previousSectionId: string | undefined,
  nextSectionId: string | undefined,
  preview: VirtualTreeListRowProps["preview"],
) => {
  const first = row.kind === "section-header" || row.sectionId !== previousSectionId;
  const last = row.sectionId !== nextSectionId;
  return {
    "data-tree-list-drop-group": "",
    "data-drop-group": "",
    "data-drop-first": first || undefined,
    "data-drop-last": last || undefined,
    css: preview?.groupId
      ? {
          "--drop-top": row.kind === "section-header" ? `${preview.groupInsets.top}px` : undefined,
          "--drop-bottom": last ? `${preview.groupInsets.bottom}px` : undefined,
        }
      : undefined,
  };
};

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
      current.offset !== next.offset ||
      current.measure !== next.measure ||
      current.resize !== next.resize ||
      current.padding !== next.padding ||
      current.sectionGap !== next.sectionGap ||
      current.nextSectionId !== next.nextSectionId ||
      current.previousSectionId !== next.previousSectionId ||
      current.dropGroupId !== next.dropGroupId ||
      contentChanged(current, next)
    );
  }

  render() {
    const {
      index,
      start,
      offset,
      measure,
      resize,
      sortable,
      preview,
      padding,
      sectionGap,
      nextSectionId,
      previousSectionId,
      dropGroupId,
      ...content
    } = this.props;
    const { row, onNavigate, onSectionContextMenu, onMoveNode } = content;
    const highlighted = Boolean(dropGroupId && dropGroupId === row.sectionId);
    return (
      <Box
        ref={this.measure}
        data-index={index}
        data-tree-list-row={row.kind}
        {...(highlighted ? dropGroupProps(row, previousSectionId, nextSectionId, preview) : {})}
        layerStyle={highlighted ? "dropTarget" : undefined}
        position="absolute"
        top="0"
        left="0"
        w="full"
        pb={padding}
        pointerEvents={offset ? "none" : undefined}
        style={{ transform: `translateY(${start + offset}px)` }}
      >
        <VirtualRowBody
          sortable={sortable}
          preview={preview}
          {...content}
          onRowFocus={this.focus}
          onNavigate={onNavigate && this.navigate}
          onToggleSection={this.toggleSection}
          onToggleNode={this.toggleNode}
          onSectionContextMenu={onSectionContextMenu && this.menu}
          onMoveNode={onMoveNode && this.move}
        />
        {sortable && row.sectionId !== nextSectionId ? (
          <SectionGap sectionId={row.sectionId} nextSectionId={nextSectionId} gap={sectionGap} />
        ) : null}
      </Box>
    );
  }
}

export const VirtualTreeList = (props: VirtualTreeListProps) => {
  const selection = useContext(TreeListSelectionContext);
  const {
    rows: originalRows,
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
    preview: originalPreview = null,
    sectionGap = "0",
  } = props;

  const { rows, offsets, preview } = virtualTreePreview(originalRows, props.draggedId, originalPreview);
  const nativeDrag = useContext(TreeMovePreview);
  const draggedId = props.draggedId ?? nativeDrag?.source;
  const draggedIndex = draggedId
    ? rows.findIndex((row) => {
        if (row.kind === "node") return row.node.id === draggedId;
        return row.kind === "section-header" && toSectionDragId(row.sectionId) === draggedId;
      })
    : -1;
  const { virtualizer, virtualItems, totalSize } = useVirtualizer({
    count: rows.length,
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      if (draggedIndex >= 0 && !indexes.includes(draggedIndex))
        indexes.splice(draggedIndex < indexes[0] ? 0 : indexes.length, 0, draggedIndex);
      return indexes;
    },
    getScrollElement: () => scrollRef.current,
    estimateSize: () => VIRTUAL_ROW_ESTIMATE,
    overscan: VIRTUAL_ROW_OVERSCAN,
    getItemKey: (index) => rows[index]?.key ?? index,
  });
  // Folding a lifted folder must not clamp the viewport before Escape can restore it.
  const restingHeight = useRef(0);
  useLayoutEffect(() => {
    if (!draggedId) restingHeight.current = totalSize;
  }, [draggedId, totalSize]);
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
      style={{ height: totalSize, minHeight: draggedId ? restingHeight.current : undefined }}
      onKeyDown={keyboard.handleKeyDown}
      onKeyDownCapture={keyboard.handleKeyDownCapture}
    >
      {virtualItems.map((virtualItem) => {
        const row = rows[virtualItem.index];
        if (!row) return null;
        const nextRow = rows[virtualItem.index + 1];
        const previousRow = rows[virtualItem.index - 1];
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
            offset={offsets.get(row.key) ?? 0}
            padding={!nextRow || (sortable && endsSection) ? "0" : rowGap}
            sortable={sortable}
            preview={preview}
            sectionGap={sectionGap}
            nextSectionId={nextRow?.sectionId}
            previousSectionId={previousRow?.sectionId}
            dropGroupId={preview?.groupId ?? nativeDrag?.groupId}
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
