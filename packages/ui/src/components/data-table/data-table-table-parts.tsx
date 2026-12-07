import type { ViewSortDirection } from "@pstdio/sdk/extensions";
import { type Cell, flexRender, type Header, type Row } from "@tanstack/react-table";
import { Button } from "@ui-sdk/react/button";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronsUpDown, EyeOff, ListFilter } from "lucide-react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal, useUiPortalContainer } from "@/utils/ui-scope";
import { ListRow } from "../list-row/list-row";
import type { DataTableColumnMeta } from "./data-table-column-meta";
import { DataTableManagedColumnHeader } from "./data-table-managed-column-header";
import type { DataTableCellContext, DataTableProps, RowData } from "./types";

/** The header field menu is a shortcut into the view: it never keeps a sort or filter of its own. */
export interface DataTableFieldMenu {
  sortFor: (columnId: string) => ViewSortDirection | undefined;
  onSort: (columnId: string, direction: ViewSortDirection) => void;
  onFilterBy: (columnId: string) => void;
  onHide: (columnId: string) => void;
}

interface DataTableColumnHeaderProps {
  header: Header<RowData, unknown>;
  canMove: boolean;
  columnWidth?: number;
  onResize: (width: number | undefined) => void;
  hasDescription?: boolean;
  fieldMenu?: DataTableFieldMenu;
}

const sortIcon = (direction: ViewSortDirection | undefined) => {
  if (direction === "asc") return ArrowUpNarrowWide;
  if (direction === "desc") return ArrowDownWideNarrow;
  return ChevronsUpDown;
};

const sortDirections = { asc: "ascending", desc: "descending" } as const;

interface FieldMenuItemProps {
  value: string;
  label: string;
  icon: typeof ListFilter;
  onActivate: () => void;
}

const FieldMenuItem = ({ value, label, icon: Icon, onActivate }: FieldMenuItemProps) => (
  <Menu.Item value={value} asChild>
    <ListRow asChild variant="full-width" label={label} icon={<Icon size={16} aria-hidden />} onActivate={onActivate} />
  </Menu.Item>
);

export const DataTableColumnHeader = (props: DataTableColumnHeaderProps) => {
  const { header, canMove, columnWidth, onResize, hasDescription, fieldMenu } = props;
  const columnId = header.column.id;
  const sort = fieldMenu?.sortFor(columnId);
  const SortIcon = sortIcon(sort);
  const portal = useUiPortalContainer() ?? globalThis.document?.body ?? null;
  const isDataColumn = header.column.getCanResize();
  const meta = header.column.columnDef.meta as DataTableColumnMeta | undefined;
  const tooltipContent =
    columnId === "rowSelection" ? "Select all" : flexRender(header.column.columnDef.header, header.getContext());

  return (
    <DataTableManagedColumnHeader
      columnId={columnId}
      label={meta?.headerLabel ?? columnId}
      canMove={isDataColumn && canMove}
      columnWidth={columnWidth}
      onResize={isDataColumn ? onResize : undefined}
      aria-sort={sort ? sortDirections[sort] : undefined}
      scope="col"
      className="pstdio-data-table-header-cell"
    >
      <Tooltip content={tooltipContent} disabled={hasDescription} portalRef={{ current: portal }}>
        <div className="group pstdio-data-table-header-content">
          <div className="pstdio-data-table-header-label">
            {flexRender(header.column.columnDef.header, header.getContext())}
          </div>
          {isDataColumn && fieldMenu ? (
            <Menu.Root>
              <Menu.Trigger asChild>
                <Button
                  className="pstdio-data-table-field-menu"
                  data-size="2xs"
                  data-variant="ghost"
                  data-sorted={Boolean(sort) || undefined}
                  aria-label={sort ? `Sorted ${sort}` : "Column options"}
                >
                  <SortIcon size={14} aria-hidden />
                </Button>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content zIndex="popover" bg="bg">
                    <FieldMenuItem
                      value="sort-asc"
                      label="Sort ascending"
                      icon={ArrowUpNarrowWide}
                      onActivate={() => fieldMenu.onSort(columnId, "asc")}
                    />
                    <FieldMenuItem
                      value="sort-desc"
                      label="Sort descending"
                      icon={ArrowDownWideNarrow}
                      onActivate={() => fieldMenu.onSort(columnId, "desc")}
                    />
                    <Menu.Separator />
                    <FieldMenuItem
                      value="filter"
                      label="Filter by this field"
                      icon={ListFilter}
                      onActivate={() => fieldMenu.onFilterBy(columnId)}
                    />
                    <FieldMenuItem
                      value="hide"
                      label="Hide column"
                      icon={EyeOff}
                      onActivate={() => fieldMenu.onHide(columnId)}
                    />
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
          ) : null}
        </div>
      </Tooltip>
    </DataTableManagedColumnHeader>
  );
};

interface DataTableCellViewProps {
  cell: Cell<RowData, unknown>;
  row: Row<RowData>;
  wrapRows: boolean;
  getCellContextMenuActions?: DataTableProps["getCellContextMenuActions"];
}

const DataTableCellView = (props: DataTableCellViewProps) => {
  const { cell, row, wrapRows, getCellContextMenuActions } = props;
  const columnMeta = cell.column.columnDef.meta as DataTableColumnMeta | undefined;
  const cellStyle = columnMeta?.getCellStyle?.(cell.getValue());
  const cellContext: DataTableCellContext = {
    row: row.original,
    rowId: row.id,
    columnId: cell.column.id,
    value: cell.getValue(),
  };
  const contextActions =
    getCellContextMenuActions?.(cellContext).map((action) => ({
      key: action.label,
      label: action.label,
      icon: action.icon,
      onSelect: action.runOnSelect ? () => action.onSelect(cellContext) : undefined,
      onClick: action.runOnSelect ? undefined : () => action.onSelect(cellContext),
    })) ?? [];
  const cellElement = (
    <td
      data-column-id={cell.column.id}
      className="pstdio-data-table-body-cell"
      data-wrap={wrapRows || undefined}
      style={cellStyle}
    >
      {flexRender(cell.column.columnDef.cell, cell.getContext())}
    </td>
  );

  if (contextActions.length === 0) return cellElement;

  return (
    <ResourceContextMenu key={cell.id} actions={contextActions}>
      {cellElement}
    </ResourceContextMenu>
  );
};

interface DataTableBodyRowProps {
  row: Row<RowData>;
  rowIsInteractive: boolean;
  rowIsActive: boolean;
  rowIsSelected: boolean;
  wrapRows: boolean;
  onRowClick?: DataTableProps["onRowClick"];
  getCellContextMenuActions?: DataTableProps["getCellContextMenuActions"];
}

export const DataTableBodyRow = (props: DataTableBodyRowProps) => {
  const { row, rowIsInteractive, rowIsActive, rowIsSelected, wrapRows, onRowClick, getCellContextMenuActions } = props;

  return (
    <tr
      className="pstdio-data-table-body-row"
      data-active={rowIsActive || undefined}
      data-selected={rowIsSelected || undefined}
      data-interactive={rowIsInteractive || undefined}
      aria-selected={rowIsSelected || undefined}
      onClick={rowIsInteractive ? () => onRowClick?.(row.original) : undefined}
    >
      {row.getVisibleCells().map((cell) => (
        <DataTableCellView
          key={cell.id}
          cell={cell}
          row={row}
          wrapRows={wrapRows}
          getCellContextMenuActions={getCellContextMenuActions}
        />
      ))}
    </tr>
  );
};
