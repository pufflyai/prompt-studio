import type { KanbanRendererMove, ViewFilterGroup, ViewFilterRule, ViewSort } from "@pstdio/sdk/extensions";
import { type ReactNode, useState } from "react";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import type { CollectionPageControl } from "../collection-view/collection-page";
import { withTitleField } from "../collection-view/collection-view-fields";
import { countFilterRules } from "../collection-view/collection-view-filter";
import { emptyGroupKey } from "../collection-view/collection-view-grouping";
import { useCollectionViews } from "../collection-view/use-collection-views";
import { type BoardCardParts, BoardFrame, type BoardParts } from "./board-layout";
import type { KanbanActionErrorHandler } from "./kanban-renderer-action";
import type { KanbanRendererBoardColumn, KanbanRendererBoardColumnAction } from "./kanban-renderer-board";
import { buildKanbanBoardColumns, narrowKanbanRows } from "./kanban-renderer-board-columns";
import { KanbanRendererContent } from "./kanban-renderer-content";
import { KanbanRendererCreateDialog } from "./kanban-renderer-create-dialog";
import { groupRows } from "./kanban-renderer-grouping";
import { resolveKnownColumnKeys } from "./kanban-renderer-helpers";
import { buildKanbanRendererListItems } from "./kanban-renderer-list-items";
import { kanbanMoveHandlers } from "./kanban-renderer-move-handlers";
import { applyKanbanPageCounts, pageTotal } from "./kanban-renderer-page";
import { KanbanRendererToolbar } from "./kanban-renderer-toolbar";
import { buildSwimlanes } from "./swimlanes";
import type {
  AttributeDescriptor,
  KanbanRendererCreateRowConfig,
  KanbanRendererCreateSubmission,
  KanbanRendererPendingCreation,
  KanbanRendererRow,
  KanbanRendererSavedView,
  KanbanRendererSettings,
  KanbanRendererViewsSource,
} from "./types";
import { NO_GROUPING } from "./types";
import { kanbanRendererInitialState, useKanbanRendererStore } from "./use-kanban-renderer-store";
import { useKanbanSearch } from "./use-kanban-search";
import { useResolvedAttributes } from "./use-resolved-attributes";

/** Board-column behavior and menu configuration for a resolved column group. */
export interface BoardColumnConfig {
  /** Chakra color palette used for the column header and group badges. */
  color?: string;
  /** @deprecated Remove this option. Cards can always be dragged between columns. */
  canDragIn?: boolean;
  /** @deprecated Remove this option. Cards can always be dragged between columns. */
  canDragOut?: boolean;
  canCreate?: boolean;
  actions?: KanbanRendererBoardColumnAction[];
}

/** Switchable list/board renderer for rows with typed attributes, filtering, grouping, and ordering. */
export interface KanbanRendererProps<TRow extends KanbanRendererRow = KanbanRendererRow> {
  /** Place the live parts in a custom layout. Keep the dialog mounted to support creation. */
  children?: (parts: BoardParts) => ReactNode;
  /** Compose a card body inside the existing drag, selection, menu and keyboard boundary. */
  renderCard?: (row: TRow, content: ReactNode, parts: BoardCardParts) => ReactNode;
  extensionLaneAvailable?: boolean;
  renderLane?: (columns: KanbanRendererBoardColumn[], eligibleKeys: string[]) => ReactNode;
  /** Temporary rules for boards whose provider returns all rows. */
  laneRules?: ViewFilterRule[];
  laneColumnKeys?: string[];
  /** Provider-filtered rows. Search and scrolling request bounded pages. */
  page?: CollectionPageControl;
  /** Stable rows to render. Each row must have an id, title, and attributes map. */
  rows: TRow[];
  /** Persistent key used by the renderer store for view, filter, grouping, ordering, and list expansion settings. */
  storageKey: string;
  itemLabel?: string;
  /** Attribute descriptors that define display, filtering, grouping, ordering, and board columns. */
  attributes: AttributeDescriptor[];
  selectedRowId?: string | null;
  emptyState?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Replaces the data area while a query is unavailable, keeping its controls mounted. */
  contentPlaceholder?: ReactNode;
  defaultSettings?: Partial<KanbanRendererSettings>;
  defaultFilter?: ViewFilterGroup;
  defaultSorts?: ViewSort[];
  viewsSource?: KanbanRendererViewsSource;
  defaultViews?: KanbanRendererSavedView[];
  defaultActiveViewId?: string;
  hideToolbar?: boolean;
  toolbarActions?: ReactNode;
  toolbarLeading?: ReactNode;
  onRowClick?: (row: TRow) => void;
  /** Reports a failed badge edit or complete move once and consumes its rejection. */
  onActionError?: KanbanActionErrorHandler;
  /** Called when a row attribute changes through drag/drop, board movement, or inline controls. */
  onAttributeChange?: (rowId: string, attributeId: string, value: unknown) => Promise<void> | void;
  /** Called for manual row ordering when a dragged row is dropped before another row. Only used while the view has no sorts. */
  onMove?: (move: KanbanRendererMove) => Promise<void> | void;
  onReorder?: (rowId: string, beforeRowId?: string) => Promise<void> | void;
  createRow?: KanbanRendererCreateRowConfig;
  createDraftAuthority?: string;
  pendingCreations?: readonly KanbanRendererPendingCreation[];
  onCreateRow?: (submission: KanbanRendererCreateSubmission) => Promise<void> | void;
  onColumnAction?: (columnId: string, actionId: string) => Promise<void> | void;
  getBoardColumnConfig?: (groupKey: string) => BoardColumnConfig;
  getRowContextMenuActions?: (row: TRow) => ResourceContextAction[];
}

const bindLaneColumns = (
  renderLane: KanbanRendererProps["renderLane"],
  grouping: string,
  attributes: AttributeDescriptor[],
) => {
  if (!renderLane) return undefined;

  const keys = resolveKnownColumnKeys(grouping, attributes) ?? [];
  const field = attributes.find((attribute) => attribute.id === grouping);
  return (columns: KanbanRendererBoardColumn[]) =>
    renderLane(columns, [
      ...new Set([...keys, ...columns.map(({ id }) => id), ...(field ? [emptyGroupKey(field)] : [])]),
    ]);
};

const groupRendererRows = (
  rows: KanbanRendererRow[],
  visibleRows: KanbanRendererRow[],
  attributes: AttributeDescriptor[],
  settings: KanbanRendererSettings,
  filter: ViewFilterGroup,
  props: Pick<KanbanRendererProps, "renderLane" | "laneColumnKeys" | "page">,
) => {
  const columnFilter = props.renderLane && settings.viewMode === "board" ? undefined : filter;
  const localGrouped = groupRows(visibleRows, {
    attributes,
    columnGrouping: settings.columnGrouping,
    rowGrouping: settings.rowGrouping,
    knownColumnKeys: resolveKnownColumnKeys(
      settings.columnGrouping,
      attributes,
      columnFilter,
      rows,
      props.laneColumnKeys,
    ),
    structureRows: rows,
  });
  return applyKanbanPageCounts(
    localGrouped,
    props.page?.result?.groups,
    attributes,
    settings,
    props.page?.result?.filteredTotal,
  );
};

export const useBoardParts = <TRow extends KanbanRendererRow>(props: KanbanRendererProps<TRow>) => {
  const {
    rows,
    storageKey,
    attributes: rawAttributes,
    selectedRowId = null,
    emptyState,
    emptyTitle = "No rows found",
    emptyDescription = "Try changing filters or display settings.",
    contentPlaceholder,
    defaultSettings,
    defaultFilter,
    defaultSorts,
    viewsSource,
    defaultViews,
    defaultActiveViewId,
    onRowClick,
    onActionError,
    onAttributeChange,
    onReorder,
    onMove,
    createRow,
    onCreateRow,
    onColumnAction,
    getBoardColumnConfig,
    getRowContextMenuActions,
    hideToolbar = false,
    toolbarActions,
    toolbarLeading,
  } = props;

  const initialState = kanbanRendererInitialState({
    settings: defaultSettings,
    filter: defaultFilter,
    sorts: defaultSorts,
  });
  const attributes = useResolvedAttributes(rawAttributes);
  const fields = withTitleField(attributes);
  useCollectionViews({ ...props, initialState, fields });
  const [createColumnId, setCreateColumnId] = useState<string | null>(null);
  const { search, setSearch, resultSearch } = useKanbanSearch(props.page);
  const settings = useKanbanRendererStore(storageKey, (state) => state.settings, initialState);
  const filter = useKanbanRendererStore(storageKey, (state) => state.filter, initialState);
  const activeViewId = useKanbanRendererStore(storageKey, (state) => state.activeViewId, initialState);
  const sorts = useKanbanRendererStore(storageKey, (state) => state.sorts, initialState);
  const expandedGroups = useKanbanRendererStore(storageKey, (state) => state.expandedGroups, initialState);
  const setExpandedGroup = useKanbanRendererStore(storageKey, (state) => state.setExpandedGroup, initialState);
  const setOpenMenu = useKanbanRendererStore(storageKey, (state) => state.setOpenMenu, initialState);

  const { filteredRows, visibleRows, columnTotals } = narrowKanbanRows({
    rows,
    providerFiltered: Boolean(props.page),
    laneRules: props.laneRules,
    filter,
    fields,
    attributes,
    settings,
    search: resultSearch,
  });
  const grouped = groupRendererRows(rows, visibleRows, attributes, settings, filter, props);

  const listItems =
    settings.viewMode === "list"
      ? buildKanbanRendererListItems({
          settings,
          sorts,
          presorted: Boolean(props.page),
          hasPageGroupCounts: props.page?.result?.groups.some(
            (group) => !group.parent && group.field === settings.columnGrouping,
          ),
          search: resultSearch,
          visibleRows,
          grouped,
          attributes,
          onRowClick,
          onActionError,
          onAttributeChange,
          onReorder,
          onMove,
          getRowContextMenuActions,
        })
      : [];

  const boardColumns =
    settings.viewMode === "board"
      ? buildKanbanBoardColumns({
          grouped,
          settings,
          sorts,
          presorted: Boolean(props.page),
          fields,
          attributes,
          search: resultSearch,
          columnTotals: resultSearch.trim() ? columnTotals : undefined,
          getBoardColumnConfig,
          renderCard: props.renderCard,
          getRowContextMenuActions,
          onAttributeChange,
          onActionError,
          onRowClick,
        })
      : [];

  const { handleBoardMoveItem, handleBoardMoveToGroup } = kanbanMoveHandlers({
    attributes,
    settings,
    sorts,
    onMove,
    onActionError,
    onAttributeChange,
    onReorder,
  });

  const toolbar = hideToolbar ? null : (
    <KanbanRendererToolbar
      schemaUnavailable={contentPlaceholder != null}
      extensionLaneAvailable={props.extensionLaneAvailable}
      itemLabel={props.itemLabel}
      rows={rows}
      page={props.page}
      storageKey={storageKey}
      attributes={attributes}
      defaultSettings={defaultSettings}
      defaultFilter={defaultFilter}
      defaultSorts={defaultSorts}
      search={search}
      onSearchChange={setSearch}
      searchResultLabel={
        resultSearch.trim()
          ? `${props.page?.result?.filteredTotal ?? visibleRows.length} of ${pageTotal(props.page?.result?.total, filteredRows)}`
          : undefined
      }
      viewsSource={viewsSource}
      defaultViews={defaultViews}
      defaultActiveViewId={defaultActiveViewId}
      leading={toolbarLeading}
      actions={toolbarActions}
    />
  );
  const content = (
    <KanbanRendererContent
      manualOrder={sorts.length === 0 && Boolean(onMove || onReorder)}
      renderLane={bindLaneColumns(props.renderLane, settings.columnGrouping, attributes)}
      contentPlaceholder={contentPlaceholder}
      sourceCount={pageTotal(props.page?.result?.total, rows)}
      filteredCount={pageTotal(props.page?.result?.total, filteredRows)}
      visibleCount={visibleRows.length}
      search={resultSearch}
      ruleCount={countFilterRules(filter)}
      onClearSearch={() => setSearch("")}
      onEditFilter={hideToolbar ? undefined : () => setOpenMenu("filter")}
      viewMode={settings.viewMode}
      boardColumns={boardColumns}
      swimlanes={buildSwimlanes(settings, attributes, visibleRows, boardColumns)}
      swimlaneKey={JSON.stringify([
        activeViewId,
        settings.swimlanes !== "extension" && settings.swimlanes?.field,
        settings.columnGrouping,
        settings.rowGrouping,
      ])}
      pendingCreations={props.pendingCreations}
      listItems={listItems}
      listExpandedGroups={expandedGroups}
      selectedRowId={selectedRowId}
      emptyState={emptyState}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      onBoardMoveItem={handleBoardMoveItem}
      onBoardMoveToGroup={handleBoardMoveToGroup}
      onCreateRow={createRow && onCreateRow ? setCreateColumnId : undefined}
      onColumnAction={onColumnAction}
      onListExpandedGroupChange={setExpandedGroup}
      listKey={`${settings.columnGrouping}:${settings.rowGrouping}`}
      onLoadMore={props.page?.result?.cursor ? props.page.onLoadMore : undefined}
      loadingMore={props.page?.loading}
      pageCursor={props.page?.result?.cursor}
    />
  );
  const dialog =
    createRow && onCreateRow && createColumnId ? (
      <KanbanRendererCreateDialog
        open
        columnId={createColumnId}
        columnAttributeId={settings.columnGrouping === NO_GROUPING ? undefined : settings.columnGrouping}
        attributes={attributes}
        config={createRow}
        key={props.createDraftAuthority}
        draftKey={JSON.stringify([storageKey, props.createDraftAuthority, activeViewId, filter])}
        filter={filter}
        onClose={() => setCreateColumnId(null)}
        onSubmit={onCreateRow}
      />
    ) : null;
  return { toolbar, content, dialog } satisfies BoardParts;
};

export const Board = <TRow extends KanbanRendererRow>(props: KanbanRendererProps<TRow>) => {
  const parts = useBoardParts(props);
  if (props.children) return <>{props.children(parts)}</>;
  return <BoardFrame parts={parts} />;
};

/** Compatibility export for existing views. */
export const KanbanRenderer = Board;
