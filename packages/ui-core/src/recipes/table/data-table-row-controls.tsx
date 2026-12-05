/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import type { Row, RowData } from "@tanstack/react-table";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown, ChevronRight, Ellipsis, X } from "lucide-react";
import { Bubble } from "../../components/bubble";
import { IconButton, IconButtonTooltip } from "../../components/icon-button";
import { Badge, row } from "../../components/layout";
import type { DataTableAction, DataTableSelectionAction } from "./data-table";

const groupButton = css({
  justifyContent: "flex-start",
  inlineSize: "100%",
  blockSize: "var(--pstdio-data-row-height)",
  paddingInline: "var(--pstdio-space-md)",
  border: 0,
  borderRadius: 0,
  fontWeight: "inherit",
});

export const DataTableGroupHeader = ({
  label,
  count,
  columnCount,
  collapsed,
  onToggle,
}: {
  label: string;
  count: number;
  columnCount: number;
  collapsed: boolean;
  onToggle?: () => void;
}) => (
  <th scope="rowgroup" colSpan={columnCount}>
    {onToggle ? (
      <IconButton
        data-variant="ghost"
        css={groupButton}
        aria-expanded={!collapsed}
        aria-label={`${label} · ${count}`}
        onClick={onToggle}
      >
        {collapsed ? <ChevronRight aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        {label}
        <Badge aria-hidden="true">{count}</Badge>
      </IconButton>
    ) : (
      <div css={row}>
        {label}
        <Badge>{count}</Badge>
      </div>
    )}
  </th>
);

// Reserve space in the scroll flow so the final row can scroll above the bubble.
const selectionDock = css({
  boxSizing: "border-box",
  position: "sticky",
  insetBlockEnd: 0,
  insetInlineStart: 0,
  zIndex: 1,
  display: "grid",
  justifyItems: "center",
  inlineSize: "100cqi",
  marginBlockStart: "auto",
  padding: "var(--pstdio-space-md)",
  pointerEvents: "none",
  "& > *": { pointerEvents: "auto" },
});

export const DataTableSelection = <T extends RowData>({
  rows,
  actions,
  onClear,
}: {
  rows: Row<T>[];
  actions?: readonly DataTableSelectionAction<T>[];
  onClear: () => void;
}) => (
  <div css={selectionDock}>
    <Bubble role="group" aria-label="Selection actions">
      <IconButton className="pstdio-action-quiet" data-variant="ghost" aria-label="Clear selection" onClick={onClear}>
        <X aria-hidden="true" />
      </IconButton>
      <span role="status">{rows.length} selected</span>
      {actions?.map(({ id, label, onSelect }) => (
        <Button
          className="pstdio-action-compact"
          key={id}
          onClick={() => onSelect(rows.map(({ original }) => original))}
        >
          {label}
        </Button>
      ))}
    </Bubble>
  </div>
);

export const DataTableRowActions = <T extends RowData>({
  actions,
  label,
  row,
}: {
  actions?: readonly DataTableAction<T>[];
  label: string;
  row: T;
}) => {
  if (!actions?.length) return null;
  return (
    <Menu>
      <IconButtonTooltip label={`Actions for ${label}`}>
        <MenuTrigger className="pstdio-action-quiet">
          <Ellipsis aria-hidden="true" />
        </MenuTrigger>
      </IconButtonTooltip>
      <MenuContent className="pstdio-collection-menu" aria-label={`Actions for ${label}`}>
        {actions.map((action) => (
          <MenuItem
            key={action.id}
            value={action.id}
            data-destructive={action.destructive || undefined}
            onSelect={() => action.onSelect(row)}
          >
            {action.icon}
            {action.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};
