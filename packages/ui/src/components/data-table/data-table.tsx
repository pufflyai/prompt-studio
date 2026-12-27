import { ViewLayout } from "@/components/view-layout";
import "./data-table.css";

import { Flex } from "@chakra-ui/react";
import type { ViewSort } from "@pstdio/sdk/extensions";
import { getCoreRowModel, type RowSelectionState, useReactTable } from "@tanstack/react-table";
import { useEffect, useEffectEvent, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { CollectionViewEmptyState } from "../collection-view/collection-view-empty-state";
import { findField } from "../collection-view/collection-view-fields";
import { DisplaySortControl } from "../collection-view/display-sort-control";
import { buildColumns } from "./build-columns";
import {
  dataTableLayoutColumns,
  defaultDataTableColumnSizing,
  useDataTableColumnWidths,
} from "./data-table-column-layout";
import { DataTableDisplayMenu } from "./data-table-display-menu";
import { DataTableGrid } from "./data-table-grid";
import { resolveCollapsedGroups, resolveTablePage } from "./data-table-grouping";
import { DataTableHeader } from "./data-table-header";
import { retainSelectedRows } from "./data-table-selection";
import {
  reorderDataTableColumns,
  resolveInitialPageSize,
  resolveSelectionActions,
  shouldEnableSelection,
  toggleHiddenDataTableColumn,
} from "./data-table-state";
import type { DataTableFieldMenu } from "./data-table-table-parts";
import { EditModeDataTable } from "./edit-mode-data-table";
import { PaginationFooter } from "./pagination-footer";
import type { DataTableProps } from "./types";
import { useDataTableView } from "./use-data-table-view";

const toggleSort = ([current]: ViewSort[], requested: ViewSort[]) => {
  const next = requested[0];
  return next?.attributeId === current?.attributeId && next?.direction === current?.direction ? [] : requested;
};

const toggleGroup = (groups: Set<string>, key: string) => {
  const next = new Set(groups);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

const buildFieldMenu = (view: ReturnType<typeof useDataTableView>, showToolbar?: boolean) =>
  ({
    sortFor: (columnId) => (view.sorts[0]?.attributeId === columnId ? view.sorts[0].direction : undefined),
    onSort: (columnId, direction) => view.setSorts(toggleSort(view.sorts, [{ attributeId: columnId, direction }])),
    onFilterBy:
      showToolbar === false
        ? undefined
        : (columnId) => {
            const field = findField(view.attributes, columnId);
            if (field) view.startRule(field);
          },
    onHide:
      showToolbar === false
        ? undefined
        : (columnId) =>
            view.setSettings({
              hiddenColumns: toggleHiddenDataTableColumn(view.settings.hiddenColumns, columnId, false),
            }),
  }) satisfies DataTableFieldMenu;

const DatasetDataTable = (props: DataTableProps) => {
  const {
    noBorder,
    fullWidth,
    onRowClick,
    isRowInteractive,
    activeRowId,
    columnIcons,
    columnDescriptions,
    compactHeaders,
    columnStats,
    columnRenderers,
    initialPageSize,
    pageSizeOptions = [10, 20, 30, 50, 100, 200, 500],
    rowActions = [],
    getRowActions,
    enableRowActivation = false,
    getCellContextMenuActions,
  } = props;
  const view = useDataTableView(props);
  const { settings, setSettings, sorts, setSorts, filter } = view;
  // A different filter, sort, grouping, or search starts again on the first page.
  const pageKey = JSON.stringify([view.storageKey, filter, sorts, settings.grouping, view.deferredSearch]);
  const [pagePosition, setPagePosition] = useState({ key: pageKey, index: 0 });
  const localPageIndex = pagePosition.key === pageKey ? pagePosition.index : 0;
  const displayed = props.page?.displayed ?? props.page?.request;
  const pageIndex = displayed ? Math.floor(displayed.offset / displayed.limit) : localPageIndex;
  const setPageIndex = props.page?.onPageChange ?? ((index: number) => setPagePosition({ key: pageKey, index }));
  const [localPageSize, setLocalPageSize] = useState(() => resolveInitialPageSize({ initialPageSize }));
  const pageSize = displayed?.limit ?? localPageSize;
  const setPageSize = props.page?.onPageSizeChange ?? setLocalPageSize;
  const collapseKey = JSON.stringify([view.storageKey, settings.grouping]);
  const [collapse, setCollapse] = useState({ key: collapseKey, groups: [] as string[] });
  const collapsed = resolveCollapsedGroups(collapseKey, collapse, props.page?.request.collapsedGroups);
  const [selection, setSelection] = useState({
    key: pageKey,
    ids: {} as RowSelectionState,
    rows: new Map<string, Record<string, unknown>>(),
  });
  const rowSelection = selection.key === pageKey ? selection.ids : {};
  const reportSelection = useEffectEvent((rows: Record<string, unknown>[]) => props.onSelectedRowsChange?.(rows));
  useEffect(() => {
    reportSelection(selection.key === pageKey ? [...selection.rows.values()] : []);
  }, [selection, pageKey]);
  const enableSelection = shouldEnableSelection(props);
  const selectionActions = resolveSelectionActions(props);
  const { groups } = view;
  // Rows in collapsed groups leave the pages but still count for statistics, selection, and row numbers.
  const shownRows = groups ? groups.flatMap((group) => group.rows) : view.shownRows;
  const page = resolveTablePage({
    groups,
    rows: shownRows,
    collapsed,
    index: pageIndex,
    size: pageSize,
    provider: props.page?.result,
  });
  const data = shownRows.map((row) => row.sourceRow);
  const idBySource = new Map(shownRows.map((row) => [row.sourceRow, row.id]));
  const columns = buildColumns(data, view.visibleColumnKeys, {
    columnIcons,
    columnDescriptions,
    compactHeaders,
    enableSelection,
    rowActions,
    getRowActions,
    selectedRowIds: rowSelection,
    columnRenderers,
    wrapRows: settings.wrapRows,
    rowNumbers: settings.rowNumbers,
    rowOffset: displayed?.offset,
    search: view.deferredSearch,
  });

  const table = useReactTable({
    data,
    columns,
    defaultColumn: defaultDataTableColumnSizing,
    state: { rowSelection },
    getRowId: (row) => idBySource.get(row) ?? "",
    onRowSelectionChange: (update) =>
      setSelection((previous) => {
        const ids = previous.key === pageKey ? previous.ids : {};
        const next = typeof update === "function" ? update(ids) : update;
        return {
          key: pageKey,
          ids: next,
          rows: retainSelectedRows(previous.rows, next, new Map(shownRows.map((row) => [row.id, row.sourceRow]))),
        };
      }),
    getCoreRowModel: getCoreRowModel(),
    enableMultiRowSelection: enableSelection,
    enableRowSelection: enableSelection,
    autoResetAll: false,
  });

  const columnWidths = useDataTableColumnWidths();
  const changeSort = (next: ViewSort[]) => setSorts(toggleSort(sorts, next));
  const fieldMenu = buildFieldMenu(view, props.showToolbar);

  const total = props.page?.result?.total ?? view.rows.length;
  const nothingShown = total > 0 && view.shownRows.length === 0 && Boolean(view.deferredSearch.trim());
  const moveColumn = (activeColumnId: string, overColumnId: string) =>
    setSettings({ columnOrder: reorderDataTableColumns(view.orderedColumnKeys, activeColumnId, overColumnId) });

  const toolbar = props.showToolbar !== false && (
    <DataTableHeader
      itemLabel={props.itemLabel}
      view={view}
      viewsSource={props.viewsSource}
      actions={props.toolbarActions}
      displayControl={
        <DataTableDisplayMenu
          columns={view.attributes}
          sortControl={<DisplaySortControl fields={view.attributes} sorts={sorts} onSortsChange={changeSort} />}
          settings={settings}
          statsAvailable={Boolean(columnStats)}
          onSettingsChange={setSettings}
          onColumnVisibilityChange={(columnId, visible) =>
            setSettings({ hiddenColumns: toggleHiddenDataTableColumn(settings.hiddenColumns, columnId, visible) })
          }
          onColumnReorder={moveColumn}
        />
      }
    />
  );
  const content =
    props.contentPlaceholder != null || nothingShown ? (
      <ScrollArea flex="1" minH="0">
        {props.contentPlaceholder ?? (
          <CollectionViewEmptyState search={view.deferredSearch} onClearSearch={() => view.setSearch("")} />
        )}
      </ScrollArea>
    ) : (
      <DataTableGrid
        page={props.page}
        // Built from React state, so the toolbar updates on every selection change. Reading the selection
        // from the stable table object inside the grid would let the React Compiler cache an empty list.
        selectedRecords={[
          ...retainSelectedRows(
            selection.rows,
            rowSelection,
            new Map(shownRows.map((row) => [row.id, row.sourceRow])),
          ).values(),
        ]}
        table={table}
        columns={dataTableLayoutColumns(columns)}
        columnIds={view.visibleColumnKeys}
        onMoveColumn={moveColumn}
        columnWidths={columnWidths}
        entries={page.entries}
        collapsed={collapsed}
        onToggleGroup={(key) => {
          const next = toggleGroup(collapsed, key);
          if (props.page) props.page.onCollapsedGroupsChange([...next]);
          else setCollapse({ key: collapseKey, groups: [...next] });
        }}
        settings={settings}
        data={data}
        fieldMenu={fieldMenu}
        selectionActions={enableSelection ? selectionActions : undefined}
        noBorder={noBorder}
        fullWidth={fullWidth}
        onRowClick={onRowClick}
        isRowInteractive={isRowInteractive}
        activeRowId={activeRowId}
        columnDescriptions={columnDescriptions}
        columnStats={columnStats}
        columnRenderers={columnRenderers}
        enableRowActivation={enableRowActivation}
        getCellContextMenuActions={getCellContextMenuActions}
      />
    );
  const pagination =
    page.pageCount > 1 ? (
      <PaginationFooter
        pageCount={page.pageCount}
        navigationIndex={props.page ? Math.floor(props.page.request.offset / props.page.request.limit) : undefined}
        loading={props.page?.loading}
        pageIndex={page.page}
        pageSize={pageSize}
        pageSizeOptions={pageSizeOptions}
        onPageChange={setPageIndex}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPageIndex(0);
        }}
      />
    ) : null;
  if (props.children) return <>{props.children({ toolbar, content, pagination })}</>;

  return (
    <Flex
      aria-busy={props.page?.loading}
      direction="column"
      flex="1"
      minH="0"
      minW="0"
      height="100%"
      width="100%"
      overflow="hidden"
    >
      <ViewLayout name="dataTable" parts={{ toolbar, content, pagination }} />
    </Flex>
  );
};

export const DataTable = (props: DataTableProps) => {
  if (props.editMode) return <EditModeDataTable {...props} />;
  return <DatasetDataTable {...props} />;
};
