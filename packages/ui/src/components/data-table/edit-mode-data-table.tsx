import { Box, Flex, Table, useSlotRecipe } from "@chakra-ui/react";
import { arrayMove } from "@dnd-kit/sortable";
import { useEffect, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { ViewLayout } from "@/components/view-layout";
import { dataTableRecipe } from "@/theme/recipes/data-table";
import { DataTableColumnDrag } from "./data-table-column-drag";
import {
  DataTableColumnWidths,
  defaultDataColumnWidth,
  resolveDataTableColumnLayout,
  useDataTableColumnWidths,
} from "./data-table-column-layout";
import { DataTableHeader } from "./data-table-header";
import { DataTableRowDisplayMenu } from "./data-table-row-display";
import { resolveSelectionActions, shouldEnableSelection } from "./data-table-state";
import { EditModeDataTableBody } from "./edit-mode-data-table-body";
import { EditModeDataTableHeader } from "./edit-mode-data-table-header";
import { EditModeSelectionHeader } from "./edit-mode-data-table-selection";
import { PaginationFooter } from "./pagination-footer";
import { SelectionToolbar } from "./selection-toolbar";
import type { DataTableProps } from "./types";
import { useDataTableDrafts } from "./use-data-table-drafts";
import { useDataTableView } from "./use-data-table-view";

const createId = (kind: "column" | "row") => {
  const unique = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  return `${kind}-${unique}`;
};

export const EditModeDataTable = (props: DataTableProps) => {
  const {
    data,
    editMode,
    fullWidth = false,
    initialPageSize = 30,
    pageSizeOptions = [10, 20, 30, 50],
    isReadOnly = true,
    getRowId,
    columnIcons,
    toolbarStorageKey,
  } = props;
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(() => Math.min(Math.max(initialPageSize, 1), 50));
  const drafts = useDataTableDrafts({ data, editMode, getRowId, isReadOnly });
  const { rowIdFor } = drafts;
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const columns = editMode?.columns ?? [];
  const columnKeys = columns.map((column) => column.id);
  // Edit mode owns its columns, so keys outside them, such as row ids, never become view fields.
  const view = useDataTableView({
    ...props,
    compactHeaders: Object.fromEntries(columns.map((column) => [column.id, column.label])),
    hiddenColumns: Object.keys(data[0] ?? {}).filter((key) => !columnKeys.includes(key)),
  });
  const wrapRows = view.settings.wrapRows;
  const rowNumbers = view.settings.rowNumbers;
  const setWrapRows = (next: boolean) => view.setSettings({ wrapRows: next });
  const filteredRendererRows = view.shownRows;
  const filteredData = filteredRendererRows.map((row) => row.sourceRow);
  const cappedPageSizeOptions = [...new Set(pageSizeOptions.filter((option) => option > 0 && option <= 50))];
  const pageCount = Math.max(Math.ceil(filteredData.length / pageSize), 1);
  const pageRows = filteredData.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
  const enableSelection = shouldEnableSelection(props);
  const selectionActions = resolveSelectionActions(props);
  const styles = useSlotRecipe({ recipe: dataTableRecipe })();
  const { widths, setWidth } = useDataTableColumnWidths();
  const layout = resolveDataTableColumnLayout(
    [
      ...(rowNumbers ? [{ id: "rowIndex", width: 36 }] : []),
      ...(enableSelection ? [{ id: "rowSelection", width: 36 }] : []),
      ...columns.map(({ id }) => ({ id, width: defaultDataColumnWidth, resizable: true })),
      ...(isReadOnly ? [] : [{ id: "editControl", width: 40 }]),
    ],
    widths,
    fullWidth ? "all" : undefined,
  );
  const canMoveColumns = !isReadOnly && columns.length > 1 && !drafts.activeHeader && !drafts.activeCell;

  useEffect(() => {
    if (pageIndex < pageCount) return;
    setPageIndex(pageCount - 1);
  }, [pageCount, pageIndex]);

  useEffect(() => {
    const visibleIds = new Set(filteredRendererRows.map((row) => row.id));
    setSelectedRowIds((current) => {
      const next = new Set([...current].filter((rowId) => visibleIds.has(rowId)));
      const isUnchanged = next.size === current.size && [...next].every((rowId) => current.has(rowId));
      return isUnchanged ? current : next;
    });
  }, [filteredRendererRows]);

  if (!editMode) return null;

  const addColumn = () => {
    const id = createId("column");
    editMode.onColumnsChange([...columns, { id, label: `Column ${columns.length + 1}`, alignment: null }]);
  };

  const removeColumn = (columnId: string) => {
    if (columns.length === 1) return;
    editMode.onColumnsChange(columns.filter((column) => column.id !== columnId));
    setWidth(columnId, undefined);
    if (drafts.activeHeader?.columnId === columnId) drafts.cancelHeader();
  };

  const moveColumn = (active: string, over: string) => {
    if (canMoveColumns)
      editMode.onColumnsChange(arrayMove(columns, columnKeys.indexOf(active), columnKeys.indexOf(over)));
  };

  const addRow = () => {
    const row = Object.fromEntries(columns.map((column) => [column.id, ""]));
    row.id = createId("row");
    editMode.onDataChange([...data, row]);
  };

  const changePageSize = (nextPageSize: number) => {
    setPageSize(Math.min(nextPageSize, 50));
    setPageIndex(0);
  };

  const removeRow = (rowId: string) => {
    editMode.onDataChange(data.filter((row, index) => rowIdFor(row, index) !== rowId));
  };

  const toggleRowSelection = (rowId: string, checked: boolean) => {
    setSelectedRowIds((current) => {
      const next = new Set(current);
      if (checked) next.add(rowId);
      else next.delete(rowId);
      return next;
    });
  };

  const allRowsSelected = filteredRendererRows.length > 0 && selectedRowIds.size === filteredRendererRows.length;
  const selectedRows = filteredRendererRows.filter((row) => selectedRowIds.has(row.id)).map((row) => row.sourceRow);
  const rowDisplayControl = (
    <DataTableRowDisplayMenu compact={!toolbarStorageKey} wrapRows={wrapRows} onWrapRowsChange={setWrapRows} />
  );

  const toolbar =
    toolbarStorageKey && props.showToolbar !== false ? (
      <DataTableHeader view={view} viewsSource={props.viewsSource} displayControl={rowDisplayControl} />
    ) : null;
  const content = (
    <Box position="relative" width="100%" minWidth="0">
      <ScrollArea
        data-table-scroll-area
        maxWidth="100%"
        showHorizontalScrollbar
        showVerticalScrollbar={false}
        viewportProps={{ overflowY: "hidden" }}
      >
        <DataTableColumnDrag columnIds={columnKeys} onMove={moveColumn}>
          <Table.Root
            css={styles.root}
            data-edit-mode="true"
            size="sm"
            tableLayout="fixed"
            style={{ width: layout.width }}
            borderWidth="1px"
            borderColor="border.subtle"
          >
            <DataTableColumnWidths columns={layout.columns} />
            <EditModeDataTableHeader
              activeHeader={drafts.activeHeader}
              canMoveColumns={canMoveColumns}
              columnIcons={columnIcons}
              columnWidths={widths}
              columns={columns}
              data={data}
              editMode={editMode}
              isReadOnly={isReadOnly}
              rowNumbers={rowNumbers}
              rowDisplayControl={toolbarStorageKey ? undefined : rowDisplayControl}
              onAddColumn={addColumn}
              onCancelHeaderEdit={drafts.cancelHeader}
              onDeleteColumn={removeColumn}
              onHeaderDraftChange={drafts.changeHeader}
              onHeaderEdit={drafts.openHeader}
              onResizeColumn={setWidth}
              onSaveHeader={drafts.commitHeader}
              selectionHeader={
                enableSelection ? (
                  <EditModeSelectionHeader
                    checked={allRowsSelected}
                    indeterminate={selectedRowIds.size > 0 && !allRowsSelected}
                    onChange={(checked) =>
                      setSelectedRowIds(checked ? new Set(filteredRendererRows.map((row) => row.id)) : new Set())
                    }
                  />
                ) : undefined
              }
            />
            <EditModeDataTableBody
              activeCell={drafts.activeCell}
              columns={columns}
              data={data}
              editMode={editMode}
              enableSelection={enableSelection}
              isReadOnly={isReadOnly}
              pageIndex={pageIndex}
              pageRows={pageRows}
              pageSize={pageSize}
              rowNumbers={rowNumbers}
              selectedRowIds={selectedRowIds}
              showNewRow={pageIndex === pageCount - 1}
              wrapRows={wrapRows}
              onActivateCell={drafts.openCell}
              onAddRow={addRow}
              onCancelCell={drafts.cancelCell}
              onCommitCell={drafts.commitCell}
              onDraftChange={drafts.changeCell}
              onRemoveRow={removeRow}
              onToggleRowSelection={toggleRowSelection}
              rowIdFor={rowIdFor}
            />
          </Table.Root>
        </DataTableColumnDrag>
      </ScrollArea>
      {enableSelection && selectedRows.length > 0 ? (
        <SelectionToolbar
          selectedCount={selectedRows.length}
          totalCount={filteredRendererRows.length}
          onClearSelection={() => setSelectedRowIds(new Set())}
          onSelectAll={() => setSelectedRowIds(new Set(filteredRendererRows.map((row) => row.id)))}
          actions={selectionActions}
          selectedRows={selectedRows}
        />
      ) : null}
    </Box>
  );
  const pagination =
    pageCount > 1 ? (
      <PaginationFooter
        pageCount={pageCount}
        pageIndex={pageIndex}
        pageSize={pageSize}
        pageSizeOptions={cappedPageSizeOptions}
        onPageChange={setPageIndex}
        onPageSizeChange={changePageSize}
      />
    ) : null;
  if (props.children) return <>{props.children({ toolbar, content, pagination })}</>;

  return (
    <Flex direction="column" width="100%" gap="2xs">
      <ViewLayout name="dataTable" parts={{ toolbar, content, pagination }} />
    </Flex>
  );
};
