/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import { type Column, flexRender, type Header, type RowData, type Table } from "@tanstack/react-table";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronsUpDown,
  Ellipsis,
  EyeOff,
  ListFilter,
  ListX,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { IconButtonTooltip } from "../../components/icon-button";
import type { useColumnDrag } from "./data-table-column-drag";

const columnDrop = css({
  "&[data-column-dragged] [draggable]": { cursor: "grabbing", opacity: 0.55 },
  "&[data-column-drop-edge]::after": {
    content: '""',
    position: "absolute",
    insetBlock: 0,
    inlineSize: "var(--pstdio-indicator-size)",
    backgroundColor: "var(--ui-ring)",
    pointerEvents: "none",
  },
  '&[data-column-drop-edge="before"]::after': { insetInlineStart: 0 },
  '&[data-column-drop-edge="after"]::after': { insetInlineEnd: 0 },
});

const headerLayout = css({
  display: "flex",
  alignItems: "center",
  minInlineSize: 0,
  paddingInlineEnd: "var(--pstdio-space-sm)",
});
const headerLabel = css({
  display: "flex",
  alignItems: "center",
  flex: "1 1 auto",
  minInlineSize: 0,
  gap: "var(--pstdio-space-xs)",
  blockSize: "var(--pstdio-row-height)",
  justifyContent: "flex-start",
  paddingInline: "var(--pstdio-space-md)",
  fontWeight: "inherit",
  "& > span": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& > svg": { flex: "none" },
  "&[draggable]": { cursor: "grab", userSelect: "none" },
});
const iconButton = css({
  flex: "none",
  "&[data-sorted]": { color: "var(--ui-foreground)" },
});
const resizeHandle = css({
  position: "absolute",
  insetBlock: 0,
  insetInlineEnd: 0,
  inlineSize: "var(--pstdio-space-xs)",
  blockSize: "100%",
  border: 0,
  borderRadius: 0,
  padding: 0,
  backgroundColor: "transparent",
  touchAction: "none",
  cursor: "col-resize",
  "&:is(:hover, :focus-visible, [data-resizing])": { backgroundColor: "var(--ui-ring)" },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

const ColumnResize = <T extends RowData>({
  header,
  table,
  label,
}: {
  header: Header<T, unknown>;
  table: Table<T>;
  label: string;
}) => {
  const { column } = header;
  return (
    <IconButtonTooltip label={`Resize ${label} column`}>
      <button
        type="button"
        css={resizeHandle}
        data-resizing={column.getIsResizing() || undefined}
        onMouseDown={header.getResizeHandler()}
        onTouchStart={header.getResizeHandler()}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
          const increase = (event.key === "ArrowRight") !== rtl;
          const size = header.getSize() + (increase ? 12 : -12);
          const { minSize = 20, maxSize = Number.MAX_SAFE_INTEGER } = column.columnDef;
          table.setColumnSizing((current) => ({
            ...current,
            [column.id]: Math.min(maxSize, Math.max(minSize, size)),
          }));
        }}
      />
    </IconButtonTooltip>
  );
};

const sortLabels = { asc: "ascending", desc: "descending" } as const;
const sortIcons = { asc: ArrowUpNarrowWide, desc: ArrowDownWideNarrow };

const ColumnSortItems = <T extends RowData>({ column }: { column: Column<T, unknown> }) => {
  const sorted = column.getIsSorted();
  return (
    <>
      <MenuRadioGroup value={sorted || ""} onValueChange={(direction) => column.toggleSorting(direction === "desc")}>
        <MenuRadioItem value="asc" closeOnSelect>
          <MenuItemIcon>
            <ArrowUpNarrowWide aria-hidden="true" />
          </MenuItemIcon>
          Sort ascending
        </MenuRadioItem>
        <MenuRadioItem value="desc" closeOnSelect>
          <MenuItemIcon>
            <ArrowDownWideNarrow aria-hidden="true" />
          </MenuItemIcon>
          Sort descending
        </MenuRadioItem>
      </MenuRadioGroup>
      {sorted && (
        <MenuItem value="clear-sort" onSelect={() => column.clearSorting()}>
          <MenuItemIcon>
            <ListX aria-hidden="true" />
          </MenuItemIcon>
          Clear sort
        </MenuItem>
      )}
    </>
  );
};

export const DataTableHeaderCell = <T extends RowData>({
  header,
  table,
  Icon,
  onFilterColumn,
  columnDrag,
}: {
  header: Header<T, unknown>;
  table: Table<T>;
  Icon?: LucideIcon;
  onFilterColumn?: (id: string) => void;
  columnDrag: ReturnType<typeof useColumnDrag<T>>;
}) => {
  const { column } = header;
  const leaf = header.subHeaders.length === 0;
  if (header.isPlaceholder) return <th colSpan={header.colSpan} />;
  const heading = column.columnDef.header;
  const label = typeof heading === "string" ? heading : column.id;
  const sorted = leaf ? column.getIsSorted() : false;
  const sortable = leaf && column.getCanSort();
  const canHide = leaf && column.getCanHide();
  const canFilter = Boolean(leaf && onFilterColumn && column.columnDef.enableColumnFilter !== false);
  const hasMenu = sortable || canFilter || canHide;
  const drag = columnDrag(column);
  const labelKeys = hasMenu ? undefined : drag?.keyboard;
  const unsortedIcon = sortable ? ChevronsUpDown : Ellipsis;
  const ColumnOptionsIcon = sorted ? sortIcons[sorted] : unsortedIcon;
  const title = (
    <>
      {Icon && <Icon aria-hidden="true" data-pstdio-icon="small" />}
      <span>{flexRender(heading, header.getContext())}</span>
    </>
  );

  return (
    <th
      css={columnDrop}
      colSpan={header.colSpan}
      scope={leaf ? "col" : "colgroup"}
      aria-sort={sorted ? sortLabels[sorted] : undefined}
      {...drag?.cell}
    >
      <div css={headerLayout}>
        <span css={headerLabel} tabIndex={labelKeys && 0} {...drag?.handle} {...labelKeys}>
          {title}
        </span>
        {hasMenu && (
          <Menu>
            <IconButtonTooltip label={`${label} column options`}>
              <MenuTrigger
                className="pstdio-action-quiet"
                css={iconButton}
                data-sorted={sorted || undefined}
                {...drag?.keyboard}
              >
                <ColumnOptionsIcon aria-hidden="true" data-pstdio-icon="small" />
              </MenuTrigger>
            </IconButtonTooltip>
            <MenuContent className="pstdio-collection-menu" aria-label={`${label} column options`}>
              {sortable && <ColumnSortItems column={column} />}
              {canFilter && (
                <MenuItem value="filter" onSelect={() => onFilterColumn?.(column.id)}>
                  <MenuItemIcon>
                    <ListFilter aria-hidden="true" />
                  </MenuItemIcon>
                  Filter by this column
                </MenuItem>
              )}
              {canHide && (
                <MenuItem value="hide" onSelect={() => column.toggleVisibility(false)}>
                  <MenuItemIcon>
                    <EyeOff aria-hidden="true" />
                  </MenuItemIcon>
                  Hide column
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
        )}
      </div>
      {leaf && column.getCanResize() && <ColumnResize header={header} table={table} label={label} />}
    </th>
  );
};

const endBoundary = css({ position: "relative" });
const endMarker = css({
  position: "absolute",
  insetInlineStart: 0,
  insetBlockEnd: 0,
  width: "var(--pstdio-space-xs)",
  blockSize: "var(--pstdio-row-height)",
  pointerEvents: "none",
});

export const DataTableEndOfRows = ({
  count,
  loading,
  onLoadMore,
}: {
  count: number;
  loading: boolean;
  onLoadMore?: () => void;
}) => {
  const marker = useRef<HTMLDivElement>(null);
  const canLoad = Boolean(onLoadMore);
  const loadMore = useEffectEvent(() => onLoadMore?.());

  useEffect(() => {
    const target = marker.current;
    const root = target?.closest('[data-slot="scroll-area-viewport"]');
    if (!count || !target || !root || loading || !canLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadMore();
      },
      { root },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [canLoad, count, loading]);

  return (
    <div css={endBoundary}>
      <div ref={marker} css={endMarker} aria-hidden="true" />
      {loading && <div role="status">Loading more rows…</div>}
    </div>
  );
};
