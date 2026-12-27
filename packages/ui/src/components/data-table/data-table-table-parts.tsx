import { Icon as ChakraIcon, Flex, IconButton, Table, Text } from "@chakra-ui/react";
import type { ViewSortDirection } from "@pstdio/sdk/extensions";
import { type Cell, flexRender, type Header, type Row } from "@tanstack/react-table";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronsUpDown, EyeOff, ListFilter } from "lucide-react";
import type { FocusEvent, KeyboardEvent } from "react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ListRow } from "../list-row/list-row";
import type { DataTableColumnMeta } from "./data-table-column-meta";
import { DataTableManagedColumnHeader } from "./data-table-managed-column-header";
import type { DataTableCellContext, DataTableProps, RowData } from "./types";

/** The header field menu is a shortcut into the view: it never keeps a sort or filter of its own. */
export interface DataTableFieldMenu {
  sortFor: (columnId: string) => ViewSortDirection | undefined;
  onSort: (columnId: string, direction: ViewSortDirection) => void;
  onFilterBy?: (columnId: string) => void;
  onHide?: (columnId: string) => void;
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

const FieldMenuItem = (props: FieldMenuItemProps) => (
  <Menu.Item value={props.value} asChild>
    <ListRow
      asChild
      variant="full-width"
      label={props.label}
      icon={<ChakraIcon as={props.icon} boxSize="16px" />}
      onActivate={props.onActivate}
    />
  </Menu.Item>
);

export const DataTableColumnHeader = (props: DataTableColumnHeaderProps) => {
  const { header, canMove, columnWidth, onResize, hasDescription, fieldMenu } = props;
  const columnId = header.column.id;
  const sort = fieldMenu?.sortFor(columnId);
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
      textTransform="none"
      borderRight="1px solid"
      borderBottomWidth="1px"
      _last={{ borderRight: "none" }}
      borderColor="border.subtle"
      paddingInlineStart="xs"
      paddingInlineEnd="xs"
      paddingY="xs"
      key={header.id}
      overflow="hidden"
      verticalAlign="middle"
      whiteSpace="nowrap"
    >
      <Tooltip content={tooltipContent} disabled={hasDescription}>
        <Flex className="group" alignItems="center" justifyContent="space-between" gap="1" flex="1" minW="0">
          <Text as="div" textStyle="label/S/medium" lineHeight="1.2" truncate>
            {flexRender(header.column.columnDef.header, header.getContext())}
          </Text>
          {isDataColumn && fieldMenu ? (
            <Menu.Root>
              <Menu.Trigger asChild>
                <IconButton
                  ml="2px"
                  size="2xs"
                  minW="auto"
                  paddingX="2xs"
                  aria-label={sort ? `Sorted ${sort}` : "Column options"}
                  variant="ghost"
                  color={sort ? "fg" : "fg.subtle"}
                >
                  <ChakraIcon as={sortIcon(sort)} boxSize="14px" />
                </IconButton>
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
                    {(fieldMenu.onFilterBy || fieldMenu.onHide) && <Menu.Separator />}
                    {fieldMenu.onFilterBy && (
                      <FieldMenuItem
                        value="filter"
                        label="Filter by this field"
                        icon={ListFilter}
                        onActivate={() => fieldMenu.onFilterBy?.(columnId)}
                      />
                    )}
                    {fieldMenu.onHide && (
                      <FieldMenuItem
                        value="hide"
                        label="Hide column"
                        icon={EyeOff}
                        onActivate={() => fieldMenu.onHide?.(columnId)}
                      />
                    )}
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
          ) : null}
        </Flex>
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
      actionLayout: action.actionLayout,
      onSelect: action.runOnSelect ? () => action.onSelect(cellContext) : undefined,
      onClick: action.runOnSelect ? undefined : () => action.onSelect(cellContext),
    })) ?? [];
  const cellElement = (
    <Table.Cell
      data-column-id={cell.column.id}
      width="fit-content"
      maxWidth="12rem"
      overflow="hidden"
      overflowWrap={wrapRows ? "anywhere" : undefined}
      padding="xs"
      paddingX={cell.column.id === "rowActions" ? "2xs" : "xs"}
      height="var(--table-row-height)"
      borderRight="1px solid"
      borderColor="border.subtle"
      _last={{ borderRight: "none" }}
      borderBottom="none"
      key={cell.id}
      textStyle="paragraph/S/regular"
      textOverflow={wrapRows || cell.column.id === "rowActions" ? undefined : "ellipsis"}
      verticalAlign={wrapRows ? "top" : "middle"}
      whiteSpace={wrapRows ? "normal" : "nowrap"}
      style={cellStyle}
    >
      {flexRender(cell.column.columnDef.cell, cell.getContext())}
    </Table.Cell>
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
  noBorder?: boolean;
  rowIsInteractive: boolean;
  rowIsActive: boolean;
  rowIsSelected: boolean;
  wrapRows: boolean;
  onRowClick?: DataTableProps["onRowClick"];
  getCellContextMenuActions?: DataTableProps["getCellContextMenuActions"];
  /** Roving focus for interactive rows: one Tab stop, arrows between rows. */
  focus?: {
    ref: (element: HTMLTableRowElement | null) => (() => void) | undefined;
    tabIndex: number;
    onFocus: () => void;
    onBlur: (event: FocusEvent<HTMLElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
}

export const DataTableBodyRow = (props: DataTableBodyRowProps) => {
  const {
    row,
    noBorder,
    rowIsInteractive,
    rowIsActive,
    rowIsSelected,
    wrapRows,
    onRowClick,
    getCellContextMenuActions,
    focus,
  } = props;
  const rowFocus = rowIsInteractive && focus;

  return (
    <Table.Row
      key={row.id}
      ref={rowFocus ? focus.ref : undefined}
      tabIndex={rowFocus ? focus.tabIndex : undefined}
      onFocus={rowFocus ? focus.onFocus : undefined}
      onBlur={rowFocus ? focus.onBlur : undefined}
      onKeyDown={
        rowFocus
          ? (event: KeyboardEvent<HTMLTableRowElement>) => {
              // Controls inside cells keep their own keys.
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onRowClick?.(row.original);
                return;
              }
              focus.onKeyDown(event);
            }
          : undefined
      }
      data-active={rowIsActive ? "true" : undefined}
      data-selected={rowIsSelected ? "true" : undefined}
      aria-selected={rowIsSelected ? "true" : undefined}
      height="var(--table-row-height)"
      cursor={rowIsInteractive ? "pointer" : undefined}
      onClick={rowIsInteractive ? () => onRowClick?.(row.original) : undefined}
      borderTop={noBorder ? "none" : "1px solid"}
      borderBottom="1px solid"
      borderRight={noBorder ? "none" : "1px solid"}
      _last={{ borderBottom: noBorder ? "none" : "1px solid", borderColor: "border.subtle" }}
      borderColor="border.subtle"
      background={rowIsActive ? "bg.active" : "bg"}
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
    </Table.Row>
  );
};
