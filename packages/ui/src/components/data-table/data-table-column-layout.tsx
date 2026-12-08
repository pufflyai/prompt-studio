import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import type { RowData } from "./types";

export const defaultDataColumnWidth = 150;
export const defaultDataTableColumnSizing = { size: defaultDataColumnWidth, minSize: 40 };

export interface DataTableColumn {
  id: string;
  width: number;
  resizable?: boolean;
}

// The TanStack table object stays stable when columns move. Use the ordered definitions.
export const dataTableLayoutColumns = (
  columns: Pick<ColumnDef<RowData, unknown>, "id" | "size" | "enableResizing">[],
) =>
  columns.flatMap(({ id, size, enableResizing }) =>
    id === undefined
      ? []
      : [
          {
            id,
            width: Math.max(defaultDataTableColumnSizing.minSize, size ?? defaultDataTableColumnSizing.size),
            resizable: enableResizing !== false,
          },
        ],
  );

export const useDataTableColumnWidths = () => {
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(() => new Map());
  const setWidth = (columnId: string, width: number | undefined) => {
    setWidths((previous) => {
      if (previous.get(columnId) === width) return previous;
      const next = new Map(previous);
      if (width === undefined) next.delete(columnId);
      else next.set(columnId, width);
      return next;
    });
  };
  return { widths, setWidth };
};

export const resolveDataTableColumnLayout = (
  columns: DataTableColumn[],
  widths: ReadonlyMap<string, number>,
  stretch?: "last" | "all",
) => {
  const canStretch = (column: DataTableColumn) => column.resizable && !widths.has(column.id);
  const lastStretchable = stretch === "last" ? columns.findLast(canStretch) : undefined;
  const layout = columns.map((column) => ({
    id: column.id,
    width: widths.get(column.id) ?? column.width,
    stretch: column === lastStretchable || (stretch === "all" && canStretch(column)),
  }));
  const total = layout.reduce((sum, column) => sum + column.width, 0);
  return {
    columns: layout,
    // Let unresized columns fill spare space without changing a manually sized column.
    width: layout.some((column) => column.stretch) ? `max(100%, ${total}px)` : total,
  };
};

export const DataTableColumnWidths = (props: {
  columns: ReturnType<typeof resolveDataTableColumnLayout>["columns"];
}) => (
  <colgroup>
    {props.columns.map((column) => (
      <col key={column.id} style={{ width: column.stretch ? undefined : column.width }} />
    ))}
  </colgroup>
);
