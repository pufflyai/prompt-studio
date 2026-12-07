import { Table, useSlotRecipe } from "@chakra-ui/react";
import type { Table as TanStackTable } from "@tanstack/react-table";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Fragment } from "react";
import { dataTableRecipe } from "@/theme/recipes/data-table";
import { DataTableColumnDrag } from "./data-table-column-drag";
import {
  type DataTableColumn,
  DataTableColumnWidths,
  resolveDataTableColumnLayout,
  type useDataTableColumnWidths,
} from "./data-table-column-layout";
import { DataTableGroupRow } from "./data-table-group-row";
import type { DataTablePageEntry } from "./data-table-grouping";
import type { DataTableRendererRow } from "./data-table-state";
import { shouldHighlightActiveRow } from "./data-table-state";
import { DataTableStatsRow } from "./data-table-stats-row";
import { DataTableBodyRow, DataTableColumnHeader, type DataTableFieldMenu } from "./data-table-table-parts";
import { SelectionToolbar } from "./selection-toolbar";
import type { DataTableProps, DataTableSelectionAction, DataTableSettings, RowData } from "./types";

export interface DataTableGridProps
  extends Pick<
    DataTableProps,
    | "noBorder"
    | "fullWidth"
    | "onRowClick"
    | "isRowInteractive"
    | "activeRowId"
    | "columnDescriptions"
    | "columnStats"
    | "columnRenderers"
    | "enableRowActivation"
    | "getCellContextMenuActions"
    | "page"
  > {
  table: TanStackTable<RowData>;
  columns: DataTableColumn[];
  columnIds: string[];
  onMoveColumn: (active: string, over: string) => void;
  /** Resized widths by column ID. Owned by the table so they survive the grid unmounting. */
  columnWidths: ReturnType<typeof useDataTableColumnWidths>;
  /** The rows and group rows of the current page, in shown order. */
  entries: DataTablePageEntry<DataTableRendererRow>[];
  collapsed: Set<string>;
  onToggleGroup: (key: string) => void;
  settings: DataTableSettings;
  /** Every shown row, for the statistics row. */
  data: RowData[];
  fieldMenu: DataTableFieldMenu;
  /** Set when rows can be selected. */
  selectionActions?: DataTableSelectionAction[];
  /** Selected rows, including rows on other pages. */
  selectedRecords: RowData[];
}

export const DataTableGrid = (props: DataTableGridProps) => {
  const { table, entries, collapsed, onToggleGroup, settings, data, fieldMenu, selectionActions } = props;
  const { columns, columnIds, onMoveColumn, columnWidths } = props;
  const { noBorder, fullWidth, onRowClick, isRowInteractive, activeRowId, columnDescriptions, columnStats } = props;
  const { enableRowActivation = false, getCellContextMenuActions } = props;
  const styles = useSlotRecipe({ recipe: dataTableRecipe })({ rowHeight: settings.rowHeight ?? "compact" });
  const tableRowsById = new Map(table.getRowModel().rows.map((row) => [row.id, row]));
  const { widths, setWidth } = columnWidths;
  const layout = resolveDataTableColumnLayout(columns, widths, fullWidth ? "last" : undefined);
  const { selectedRecords } = props;
  const selected = new Set(selectedRecords);
  const shownSelected = data.filter((row) => selected.has(row)).length;

  return (
    <div style={{ position: "relative", flex: "1", minHeight: 0 }}>
      <ScrollArea className="pstdio-data-table-scroll">
        <ScrollAreaViewport>
          <ScrollAreaContent>
            <DataTableColumnDrag columnIds={columnIds} onMove={onMoveColumn}>
              <Table.Root css={styles.root} className="data-table" tableLayout="fixed" style={{ width: layout.width }}>
                <DataTableColumnWidths columns={layout.columns} />
                <Table.Header>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <Fragment key={headerGroup.id}>
                      <Table.Row
                        className="data-table-column-header-row"
                        borderRight={noBorder ? "none" : "1px solid"}
                        borderColor="border.subtle"
                      >
                        {headerGroup.headers.map((header) => (
                          <DataTableColumnHeader
                            key={header.id}
                            header={header}
                            canMove={columnIds.length > 1}
                            columnWidth={widths.get(header.column.id)}
                            onResize={(width) => setWidth(header.column.id, width)}
                            hasDescription={Boolean(columnDescriptions?.[header.column.id])}
                            fieldMenu={fieldMenu}
                          />
                        ))}
                      </Table.Row>
                      {columnStats && settings.showStats ? (
                        <DataTableStatsRow
                          headerGroup={headerGroup}
                          rows={data}
                          columnStats={columnStats}
                          columnRenderers={props.columnRenderers}
                          summaries={props.page?.result?.statistics}
                          noBorder={noBorder}
                        />
                      ) : null}
                    </Fragment>
                  ))}
                </Table.Header>
                <Table.Body>
                  {entries.map((entry) => {
                    if (entry.kind === "group") {
                      const { key } = entry.group;
                      return (
                        <DataTableGroupRow
                          key={`group:${key}`}
                          label={entry.group.label}
                          count={entry.group.count ?? entry.group.rows.length}
                          collapsed={collapsed.has(key)}
                          columnCount={table.getVisibleLeafColumns().length}
                          onToggle={() => onToggleGroup(key)}
                        />
                      );
                    }
                    const row = tableRowsById.get(entry.row.id);
                    if (!row) return null;
                    return (
                      <DataTableBodyRow
                        key={row.id}
                        row={row}
                        noBorder={noBorder}
                        rowIsInteractive={onRowClick ? (isRowInteractive?.(row.original) ?? true) : false}
                        rowIsActive={shouldHighlightActiveRow({ enableRowActivation, activeRowId, rowId: row.id })}
                        rowIsSelected={row.getIsSelected()}
                        wrapRows={settings.wrapRows}
                        onRowClick={onRowClick}
                        getCellContextMenuActions={getCellContextMenuActions}
                      />
                    );
                  })}
                </Table.Body>
              </Table.Root>
            </DataTableColumnDrag>
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
        <ScrollAreaScrollbar orientation="horizontal">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
      {selectionActions && selectedRecords.length > 0 ? (
        <SelectionToolbar
          selectedCount={selectedRecords.length}
          totalCount={selectedRecords.length + data.length - shownSelected}
          onClearSelection={() => table.resetRowSelection()}
          onSelectAll={() => table.toggleAllRowsSelected(true)}
          actions={selectionActions}
          selectedRows={selectedRecords}
        />
      ) : null}
    </div>
  );
};
