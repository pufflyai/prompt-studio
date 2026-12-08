/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { flexRender, type Row, type RowData, type Table } from "@tanstack/react-table";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Check, type LucideIcon, Minus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { CollectionEnd } from "../../components/collection-end";
import { muted } from "../../components/layout";
import { useColumnDrag } from "./data-table-column-drag";
import { DataTableHeaderCell } from "./data-table-controls";
import { DataTableGroupHeader, DataTableRowActions, DataTableSelection } from "./data-table-row-controls";

const rowHeights = {
  compact: "var(--pstdio-row-height)",
  comfortable: "var(--pstdio-row-height-spacious)",
  tall: "var(--pstdio-row-height-tall)",
};

const grid = css({
  borderCollapse: "separate",
  borderSpacing: 0,
  tableLayout: "fixed",
  minInlineSize: "100%",
  "& :is(th, td)": {
    blockSize: "var(--pstdio-data-row-height)",
    padding: "0 var(--pstdio-space-md)",
    borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
    borderInlineEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
    textAlign: "start",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  "& :is(th, td):last-child": { borderInlineEnd: 0 },
  "& thead": { position: "sticky", insetBlockStart: 0, zIndex: 1 },
  "& thead th": {
    position: "relative",
    padding: 0,
    blockSize: "var(--pstdio-row-height)",
    backgroundColor: "var(--pstdio-surface-subtle)",
    color: "var(--ui-muted-foreground)",
    fontWeight: "var(--pstdio-font-medium)",
  },
  '& th[scope="rowgroup"]': {
    backgroundColor: "var(--pstdio-surface-subtle)",
    fontWeight: "var(--pstdio-font-medium)",
  },
  '& th[scope="rowgroup"]:has(> button)': {
    padding: 0,
    "&:is(:hover, :focus-within)": { backgroundColor: "var(--pstdio-surface-hover)" },
  },
  "& tbody tr:hover": { backgroundColor: "var(--pstdio-surface-hover)" },
  "& tbody tr[data-selected], & tbody tr[data-active]": { backgroundColor: "var(--pstdio-surface-selected)" },
  "& tbody tr[data-interactive]": { cursor: "pointer" },
  "& tbody tr:focus-visible": {
    outline: "var(--pstdio-focus-width) solid var(--ui-ring)",
    outlineOffset: "var(--pstdio-focus-inset)",
  },
  "& :is(th, td)[data-utility]": { textAlign: "center", paddingInline: "var(--pstdio-space-xs)" },
});

const singleCell = css({ whiteSpace: "normal", padding: "var(--pstdio-space-xl)" });
const viewport = css({
  containerType: "inline-size",
  minBlockSize: "var(--pstdio-table-min-height)",
  maxBlockSize: "var(--pstdio-table-max-height)",
});
const content = css({
  display: "flex",
  flexDirection: "column",
  minInlineSize: "100%",
  inlineSize: "max-content",
  minBlockSize: "var(--pstdio-table-min-height)",
  padding: 0,
});

export interface DataTableAction<T extends RowData> {
  id: string;
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  onSelect: (row: T) => void;
}

export interface DataTableSelectionAction<T extends RowData> {
  id: string;
  label: string;
  onSelect: (rows: T[]) => void;
}

export interface DataTableProps<T extends RowData> {
  table: Table<T>;
  label: string;
  groups?: Readonly<Record<string, Row<T>[] | undefined>>;
  collapsibleGroups?: boolean;
  columnIcons?: Readonly<Record<string, LucideIcon>>;
  rowHeight?: keyof typeof rowHeights;
  rowNumbers?: boolean;
  wrap?: boolean;
  loading?: boolean;
  emptyMessage?: string;
  onLoadMore?: () => void;
  pageCursor?: string;
  selectable?: boolean;
  selectionActions?: readonly DataTableSelectionAction<T>[];
  getRowLabel?: (row: T) => string;
  getRowActions?: (row: T) => readonly DataTableAction<T>[];
  onFilterColumn?: (id: string) => void;
  onRowActivate?: (row: T) => void;
  activeRowId?: string;
}

const selectionIndicator = (state: boolean | "indeterminate") => (
  <CheckboxIndicator>
    {state === "indeterminate" ? <Minus aria-hidden="true" /> : <Check aria-hidden="true" />}
  </CheckboxIndicator>
);

const rowActionSelector = "button, input, a, textarea, select, [role=button], [role=menuitem]";

const isRowBackgroundClick = (row: HTMLTableRowElement, target: EventTarget) =>
  target instanceof Element && row.contains(target) && !target.closest(rowActionSelector);

export const DataTable = <T extends RowData>({
  table,
  label,
  groups,
  collapsibleGroups,
  columnIcons,
  rowHeight = "compact",
  rowNumbers = false,
  wrap = false,
  loading = false,
  emptyMessage = "No matching rows.",
  onLoadMore,
  pageCursor,
  selectable = false,
  selectionActions,
  getRowLabel,
  getRowActions,
  onFilterColumn,
  onRowActivate,
  activeRowId,
}: DataTableProps<T>) => {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const columnDrag = useColumnDrag(table);
  const columns = table.getVisibleLeafColumns();
  const utilityCount = Number(rowNumbers) + Number(selectable) + Number(Boolean(getRowActions));
  const columnCount = Math.max(1, columns.length + utilityCount);
  // Keep the table's preferred width when the viewport is measured for fit-to-content.
  const tableWidth = `calc(${table.getTotalSize()}px + var(--pstdio-row-height) * ${utilityCount})`;
  const rows = table.getRowModel().rows;
  const rowGroups = Object.entries(groups ?? { "": rows });
  const hasRows = rowGroups.some(([, group]) => Boolean(group?.length));
  const showEmpty = !columns.length || (!hasRows && !loading && !onLoadMore);
  const visibleRows = rowGroups.flatMap(([group, entries]) =>
    collapsibleGroups && collapsed.has(group) ? [] : (entries ?? []),
  );
  const eligible = visibleRows.filter((entry) => entry.getCanSelect());
  const selected = selectable ? table.getFilteredSelectedRowModel().flatRows : [];
  const allChecked = eligible.length > 0 && eligible.every((entry) => entry.getIsSelected());
  const someChecked = eligible.some((entry) => entry.getIsSelected());
  const checked = allChecked || (someChecked && "indeterminate");
  const rowNumberById = new Map(
    rowGroups.flatMap(([, group]) => group ?? []).map((entry, index) => [entry.id, index + 1]),
  );

  return (
    <div aria-busy={loading || undefined}>
      <ScrollArea css={{ border: 0, borderRadius: 0 }}>
        <ScrollAreaViewport css={[viewport, { containIntrinsicInlineSize: tableWidth }]}>
          <ScrollAreaContent css={content}>
            <table
              css={[
                grid,
                {
                  width: tableWidth,
                  "--pstdio-data-row-height": rowHeights[rowHeight],
                },
                wrap && { "& td": { whiteSpace: "normal", overflowWrap: "anywhere" } },
              ]}
              aria-label={label}
            >
              <colgroup>
                {selectable && <col css={{ width: "var(--pstdio-row-height)" }} />}
                {rowNumbers && <col css={{ width: "var(--pstdio-row-height)" }} />}
                {columns.map((column) => (
                  <col key={column.id} css={{ width: column.getSize() }} />
                ))}
                {getRowActions && <col css={{ width: "var(--pstdio-row-height)" }} />}
              </colgroup>
              <thead>
                {table.getHeaderGroups().map((group, index, headers) => (
                  <tr key={group.id}>
                    {selectable && index === 0 && (
                      <th rowSpan={headers.length} scope="col" data-utility>
                        <Checkbox
                          checked={checked}
                          disabled={!eligible.length}
                          aria-label="Select all shown rows"
                          onCheckedChange={(next) =>
                            table.setRowSelection((previous) => {
                              const selection = { ...previous };
                              for (const { id } of eligible) {
                                if (next === true) selection[id] = true;
                                else delete selection[id];
                              }
                              return selection;
                            })
                          }
                        >
                          {selectionIndicator(checked)}
                        </Checkbox>
                      </th>
                    )}
                    {rowNumbers && index === 0 && (
                      <th rowSpan={headers.length} scope="col" aria-label="Row number" data-utility>
                        #
                      </th>
                    )}
                    {group.headers.map((header) => (
                      <DataTableHeaderCell
                        key={header.id}
                        header={header}
                        table={table}
                        Icon={columnIcons?.[header.column.id]}
                        onFilterColumn={onFilterColumn}
                        columnDrag={columnDrag}
                      />
                    ))}
                    {getRowActions && index === 0 && (
                      <th rowSpan={headers.length} scope="col" aria-label="Row actions" data-utility />
                    )}
                  </tr>
                ))}
              </thead>
              {showEmpty ? (
                <tbody>
                  <tr>
                    <td colSpan={columnCount}>
                      <div role="status" css={[muted, singleCell]}>
                        {loading ? "Loading rows…" : emptyMessage}
                      </div>
                    </td>
                  </tr>
                </tbody>
              ) : (
                rowGroups.map(([group, entries]) => {
                  if (!entries?.length) return null;
                  const isCollapsed = Boolean(collapsibleGroups && collapsed.has(group));
                  return (
                    <tbody key={group} aria-label={group || undefined}>
                      {group && (
                        <tr>
                          <DataTableGroupHeader
                            label={group}
                            count={entries.length}
                            columnCount={columnCount}
                            collapsed={isCollapsed}
                            onToggle={
                              collapsibleGroups
                                ? () =>
                                    setCollapsed((previous) => {
                                      const next = new Set(previous);
                                      if (next.has(group)) next.delete(group);
                                      else next.add(group);
                                      return next;
                                    })
                                : undefined
                            }
                          />
                        </tr>
                      )}
                      {!isCollapsed &&
                        entries.map((entry) => {
                          const rowLabel = getRowLabel?.(entry.original) ?? `row ${rowNumberById.get(entry.id)}`;
                          const rowActions = getRowActions?.(entry.original);
                          const isSelected = selectable && entry.getIsSelected();
                          return (
                            <tr
                              key={entry.id}
                              data-selected={isSelected || undefined}
                              data-active={activeRowId === entry.id || undefined}
                              data-interactive={Boolean(onRowActivate) || undefined}
                              tabIndex={onRowActivate ? 0 : undefined}
                              onClick={
                                onRowActivate
                                  ? (event) => {
                                      if (isRowBackgroundClick(event.currentTarget, event.target))
                                        onRowActivate(entry.original);
                                    }
                                  : undefined
                              }
                              onKeyDown={
                                onRowActivate
                                  ? (event) => {
                                      if (event.target !== event.currentTarget || event.key !== "Enter") return;
                                      event.preventDefault();
                                      onRowActivate(entry.original);
                                    }
                                  : undefined
                              }
                            >
                              {selectable && (
                                <td data-utility>
                                  <Checkbox
                                    aria-label={`Select ${rowLabel}`}
                                    checked={isSelected}
                                    disabled={!entry.getCanSelect()}
                                    onCheckedChange={(next) => entry.toggleSelected(next === true)}
                                  >
                                    {selectionIndicator(isSelected)}
                                  </Checkbox>
                                </td>
                              )}
                              {rowNumbers && <td data-utility>{rowNumberById.get(entry.id)}</td>}
                              {entry.getVisibleCells().map((cell) => (
                                <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                              ))}
                              {getRowActions && (
                                <td data-utility>
                                  <DataTableRowActions actions={rowActions} label={rowLabel} row={entry.original} />
                                </td>
                              )}
                            </tr>
                          );
                        })}
                    </tbody>
                  );
                })
              )}
            </table>
            {columns.length > 0 && (onLoadMore || loading) && (
              <CollectionEnd
                key={pageCursor}
                loadingLabel="Loading more rows…"
                count={rowNumberById.size}
                loading={loading}
                onLoadMore={onLoadMore}
              />
            )}
            {selected.length > 0 && (
              <DataTableSelection
                rows={selected}
                actions={selectionActions}
                onClear={() => table.resetRowSelection(true)}
              />
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="horizontal">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
        <ScrollAreaScrollbar>
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
    </div>
  );
};
