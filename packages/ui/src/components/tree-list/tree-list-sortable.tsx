import { Box, Stack, type StackProps } from "@chakra-ui/react";
import { DndContext } from "@dnd-kit/core";
import { Component, Fragment, type MouseEvent as ReactMouseEvent, useContext } from "react";
import { shallow } from "zustand/shallow";
import { ReorderOverlay } from "../primitives/drag-image";
import type { TreeListProps } from "./tree-list";
import type { TreeListLinkComponent, TreeListNavigateEvent, TreeListNode, TreeListSection } from "./tree-list.types";
import { createTreeListDropHandler, treeListCollisionDetection } from "./tree-list-drag-handling";
import { SharedTreeListDragContext, useTreeListDragSensors } from "./tree-list-drag-provider";
import { buildVirtualRows, isActiveNode, type VirtualSectionHeaderRow } from "./tree-list-model";
import { MoveContent } from "./tree-list-node-row";
import { TreeListNodes } from "./tree-list-nodes";
import { TreeListPageBoundary } from "./tree-list-page-boundary";
import { keepBelowHeader, type TreeListPreview, useTreeDragPreview } from "./tree-list-preview";
import { toSectionDragId, toSectionTailId, verticalTreeDrag } from "./tree-list-reorder";
import { TreeListReveal } from "./tree-list-reveal";
import { TreeListSectionHeader } from "./tree-list-section-header";
import { TreeListSelectionContext } from "./tree-list-selection-context";
import { canStartTreeListDrag, SectionGap, SortableHost } from "./tree-list-sortable-host";
import { VirtualTreeList } from "./tree-list-virtual";
import { useTreeListKeyboardNavigation } from "./use-tree-list-keyboard-navigation";

type TreeListRowVariant = "compact" | "tree";

interface SortableSectionGroupProps {
  section: TreeListSection;
  headerRow?: VirtualSectionHeaderRow;
  expandedNodeIds: string[];
  activeNodeId?: string | string[] | null;
  rowVariant: TreeListRowVariant;
  nodeGap: StackProps["gap"];
  sectionGap?: StackProps["gap"];
  linkComponent?: TreeListLinkComponent;
  onNavigate?: (event: TreeListNavigateEvent) => void;
  onToggleSection?: (sectionId: string) => void;
  onToggleNode?: (nodeId: string) => void;
  onMoveNode?: (sourceNodeId: string, targetNodeId?: string, position?: "before" | "after" | "inside") => void;
  onSectionContextMenu?: (event: ReactMouseEvent<HTMLElement>, sectionId: string) => void;
  preview: TreeListPreview;
  showEmptyDropZone: boolean;
  focusRowId?: string;
  onRowFocus: (id: string) => void;
}

// Pinned sections share a keyboard cursor and expansion lists. A change to a
// sibling should only reach this group if the cursor or selection crossed it.
const nodeStateChanged = (
  nodes: TreeListNode[],
  current: SortableSectionGroupProps,
  next: SortableSectionGroupProps,
): boolean =>
  nodes.some(
    ({ id, children }) =>
      (id === current.focusRowId) !== (id === next.focusRowId) ||
      isActiveNode(id, current.activeNodeId) !== isActiveNode(id, next.activeNodeId) ||
      current.expandedNodeIds.includes(id) !== next.expandedNodeIds.includes(id) ||
      (children && nodeStateChanged(children, current, next)),
  );

class SortableSectionGroup extends Component<SortableSectionGroupProps> {
  private focus = (id: string) => this.props.onRowFocus(id);
  private navigate: NonNullable<SortableSectionGroupProps["onNavigate"]> = (event) => this.props.onNavigate?.(event);
  private toggleSection = (id: string) => this.props.onToggleSection?.(id);
  private toggleNode = (id: string) => this.props.onToggleNode?.(id);
  private menu: NonNullable<SortableSectionGroupProps["onSectionContextMenu"]> = (...args) =>
    this.props.onSectionContextMenu?.(...args);
  private move: NonNullable<SortableSectionGroupProps["onMoveNode"]> = (...args) => this.props.onMoveNode?.(...args);

  shouldComponentUpdate(next: SortableSectionGroupProps) {
    const current = this.props;
    const header = current.headerRow?.key;
    return (
      current.section !== next.section ||
      !shallow(current.headerRow, next.headerRow) ||
      current.showEmptyDropZone !== next.showEmptyDropZone ||
      current.preview !== next.preview ||
      current.rowVariant !== next.rowVariant ||
      current.nodeGap !== next.nodeGap ||
      current.sectionGap !== next.sectionGap ||
      current.linkComponent !== next.linkComponent ||
      Boolean(current.onNavigate) !== Boolean(next.onNavigate) ||
      Boolean(current.onMoveNode) !== Boolean(next.onMoveNode) ||
      Boolean(current.onSectionContextMenu) !== Boolean(next.onSectionContextMenu) ||
      (current.focusRowId === undefined) !== (next.focusRowId === undefined) ||
      (current.focusRowId === header) !== (next.focusRowId === header) ||
      nodeStateChanged(current.section.nodes, current, next)
    );
  }

  render() {
    const { onNavigate, onMoveNode, onSectionContextMenu } = this.props;
    return (
      <SectionContent
        {...this.props}
        onRowFocus={this.focus}
        onNavigate={onNavigate && this.navigate}
        onToggleSection={this.toggleSection}
        onToggleNode={this.toggleNode}
        onSectionContextMenu={onSectionContextMenu && this.menu}
        onMoveNode={onMoveNode && this.move}
      />
    );
  }
}

const SectionContent = (props: SortableSectionGroupProps) => {
  const {
    section,
    headerRow,
    expandedNodeIds,
    activeNodeId,
    rowVariant,
    nodeGap,
    sectionGap,
    linkComponent,
    onNavigate,
    onToggleSection,
    onToggleNode,
    onMoveNode,
    onSectionContextMenu,
    preview,
    showEmptyDropZone,
    focusRowId,
    onRowFocus,
  } = props;

  const headerOffset = preview?.offset(toSectionDragId(section.id));
  const headerTransition = preview ? "transform {durations.moderate} {easings.enter}" : undefined;

  return (
    <SortableHost
      id={toSectionDragId(section.id)}
      disabled={section.canReorder === false}
      section
      preview={showEmptyDropZone ? null : preview}
      handle="child"
      highlighted={preview?.groupId === section.id ? preview.groupInsets : undefined}
    >
      {(listeners) => (
        <>
          {headerRow ? (
            // Drag listeners live on the header so dragging the section moves
            // it, while click-to-collapse still works via the activation
            // distance on the pointer sensor.
            <Box
              data-reorder-item={toSectionDragId(section.id)}
              transition={headerTransition}
              _motionReduce={{ transition: "none" }}
              transform={headerOffset ? `translateY(${headerOffset}px)` : undefined}
              onPointerDownCapture={(event) => {
                if (canStartTreeListDrag(event.target)) listeners?.onPointerDown?.(event);
              }}
            >
              <MoveContent id={headerRow.key}>
                <TreeListSectionHeader
                  section={headerRow.section}
                  collapsible={headerRow.collapsible}
                  expanded={headerRow.expanded}
                  focusId={headerRow.key}
                  tabIndex={headerRow.key === focusRowId ? 0 : -1}
                  onFocus={() => onRowFocus(headerRow.key)}
                  onToggle={() => onToggleSection?.(headerRow.sectionId)}
                  onContextMenu={onSectionContextMenu}
                />
              </MoveContent>
            </Box>
          ) : null}
          {/* An empty bare section is invisible until a drag starts; then it offers a row-sized drop zone. */}
          {showEmptyDropZone ? <Box h="tree-empty-drop-zone" data-tree-list-empty-drop-zone="" /> : null}
          <TreeListReveal open={!headerRow || headerRow.expanded}>
            <TreeListNodes
              sectionId={section.id}
              nodes={section.nodes}
              expandedNodeIds={expandedNodeIds}
              activeNodeId={activeNodeId}
              rowVariant={rowVariant}
              nodeGap={nodeGap}
              sectionGap={sectionGap}
              linkComponent={linkComponent}
              onNavigate={onNavigate}
              onToggleNode={onToggleNode}
              onMoveNode={onMoveNode}
              sortable
              preview={preview}
              focusRowId={focusRowId}
              onRowFocus={onRowFocus}
            />
            {section.nodes.length === 0 && section.emptyState != null ? (
              <MoveContent id={`empty:${section.id}`}>{section.emptyState}</MoveContent>
            ) : null}
            {section.pagination && (!headerRow || headerRow.expanded) ? (
              <MoveContent id={`page:section:${section.id}`}>
                <TreeListPageBoundary pagination={section.pagination} />
              </MoveContent>
            ) : null}
          </TreeListReveal>
        </>
      )}
    </SortableHost>
  );
};

type SortableSectionsProps = Omit<
  TreeListProps,
  "onReorderSections" | "onReorderNodes" | "canMove" | "expandedSectionIds" | "expandedNodeIds"
> & {
  expandedSectionIds: string[];
  expandedNodeIds: string[];
};

// Reads the drag state from the enclosing DndContext, which may be shared by several trees.
const SortableSections = (props: SortableSectionsProps) => {
  const selection = useContext(TreeListSelectionContext);
  const { sections, expandedSectionIds, expandedNodeIds, sectionGap, ...rest } = props;
  // Trees that share a drag, such as a pinned header above the main list, make room as one list.
  // On its own, each would push its rows over the next.
  const shared = useContext(SharedTreeListDragContext);
  const { drag, preview } = useTreeDragPreview(shared ?? sections);
  const rows = buildVirtualRows(sections, expandedSectionIds, expandedNodeIds);
  const keyboard = useTreeListKeyboardNavigation({
    rows,
    activeNodeId: rest.activeNodeId,
    expandedNodeIds,
    onToggleNode: rest.onToggleNode,
    onToggleSection: rest.onToggleSection,
  });
  // Empty lists need real droppable sections; there are no virtual rows to attach them to.
  if (props.virtualize && props.scrollRef && rows.length > 0)
    return (
      <VirtualTreeList
        {...props}
        rows={rows}
        scrollRef={props.scrollRef}
        sortable
        preview={keepBelowHeader(sections, preview)}
        draggedId={drag?.id}
      />
    );
  // A pinned list that takes in a row grows over the scrolling list beside it, and hides what it covers.
  const first = sections[0];
  const last = sections.at(-1);
  const above = first ? Math.max(0, -(preview?.offset(toSectionDragId(first.id)) ?? 0)) : 0;
  const below = last ? Math.max(0, preview?.offset(toSectionTailId(last.id)) ?? 0) : 0;
  return (
    <Stack
      ref={keyboard.rootRef}
      role="listbox"
      bg={above || below ? "inherit" : undefined}
      zIndex={above || below ? "1" : undefined}
      _before={
        above || below
          ? {
              content: '""',
              position: "absolute",
              insetInline: "0",
              bottom: above ? "100%" : undefined,
              top: above ? undefined : "100%",
              height: `calc(${above || below}px + {spacing.xs})`,
              bg: "inherit",
            }
          : undefined
      }
      aria-multiselectable={Boolean(selection) || undefined}
      onKeyDown={keyboard.handleKeyDown}
      onKeyDownCapture={keyboard.handleKeyDownCapture}
      data-reorder-list=""
      rowGap="0"
      columnGap={sectionGap}
      w="full"
      minW="0"
      maxW="full"
      position="relative"
    >
      {sections.map((section, index) => (
        <Fragment key={section.id}>
          <SortableSectionGroup
            section={section}
            headerRow={rows.find(
              (row): row is VirtualSectionHeaderRow => row.sectionId === section.id && row.kind === "section-header",
            )}
            expandedNodeIds={expandedNodeIds}
            rowVariant={rest.rowVariant ?? "tree"}
            nodeGap={rest.nodeGap}
            sectionGap={sectionGap}
            activeNodeId={rest.activeNodeId}
            linkComponent={rest.linkComponent}
            onNavigate={rest.onNavigate}
            onToggleSection={rest.onToggleSection}
            onToggleNode={rest.onToggleNode}
            onMoveNode={rest.onMoveNode}
            onSectionContextMenu={rest.onSectionContextMenu}
            preview={preview}
            showEmptyDropZone={
              Boolean(drag) &&
              !section.label &&
              !rows.some((row) => row.sectionId === section.id && row.kind === "node")
            }
            focusRowId={keyboard.focusRowId}
            onRowFocus={keyboard.onRowFocus}
          />
          <SectionGap sectionId={section.id} nextSectionId={sections[index + 1]?.id} gap={sectionGap} />
        </Fragment>
      ))}
    </Stack>
  );
};

export const TreeListSortable = (props: TreeListProps) => {
  const {
    sections,
    expandedSectionIds = [],
    expandedNodeIds = [],
    activeNodeId,
    rowVariant = "tree",
    sectionGap = "0",
    nodeGap = "0",
    linkComponent,
    onNavigate,
    onToggleSection,
    onToggleNode,
    onMoveNode,
    onSectionContextMenu,
    onReorderSections,
    onReorderNodes,
    canMove,
  } = props;

  const sensors = useTreeListDragSensors();
  const usesSharedDragContext = Boolean(useContext(SharedTreeListDragContext));
  const collisionDetection = treeListCollisionDetection(sections, canMove);
  const handleDragEnd = createTreeListDropHandler({
    sections,
    canMove,
    onReorderSections: (nextSectionIds) => onReorderSections?.(nextSectionIds),
    onReorderNodes,
  });

  const content = (
    <SortableSections
      sections={sections}
      expandedSectionIds={expandedSectionIds}
      expandedNodeIds={expandedNodeIds}
      activeNodeId={activeNodeId}
      rowVariant={rowVariant}
      sectionGap={sectionGap}
      nodeGap={nodeGap}
      linkComponent={linkComponent}
      onNavigate={onNavigate}
      onToggleSection={onToggleSection}
      onToggleNode={onToggleNode}
      onMoveNode={onMoveNode}
      onSectionContextMenu={onSectionContextMenu}
      virtualize={props.virtualize}
      scrollRef={props.scrollRef}
    />
  );
  if (usesSharedDragContext) return content;
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragEnd={handleDragEnd}
      {...verticalTreeDrag}
    >
      {content}
      <ReorderOverlay />
    </DndContext>
  );
};
