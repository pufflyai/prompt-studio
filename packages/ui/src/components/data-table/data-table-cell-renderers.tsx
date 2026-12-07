import type { CellContext, HeaderContext } from "@tanstack/react-table";
import { Button } from "@ui-sdk/react/button";
import { Check, ChevronDown, CircleHelp, Minus } from "lucide-react";
import { type CSSProperties, cloneElement, isValidElement, type ReactNode } from "react";
import { Checkbox } from "@/components/primitives/checkbox";
import { Tooltip } from "@/components/primitives/tooltip";
import { HighlightedText } from "../collection-view/highlighted-text";
import { ResourceActionMenu } from "../overlays/resource-action-menu";
import { CategoricalColorCell, resolveCategoricalColor } from "./categorical-color-cell";
import { ColorScaleCell, resolveColorScaleValue } from "./color-scale-cell";
import { DataTableBadgeCell } from "./data-table-badge-cell";
import { isDataTableDiffValue } from "./data-table-cell-value";
import { DataTableChartCell } from "./data-table-chart-cell";
import type { DataTableColumnMeta } from "./data-table-column-meta";
import { DataTableDateCell, formatDataTableRelativeDate } from "./data-table-date-cell";
import { DataTableDiffCell } from "./data-table-diff-cell";
import { DataTableImageCell } from "./data-table-image-cell";
import { DataTablePathCell } from "./data-table-path-cell";
import { formatDisplayValue } from "./helpers";
import { JsonCell } from "./json-cell";
import type { DataTableColumnRenderer, DataTableRowAction, RowData } from "./types";

const toSingleLineElement = (element: ReactNode) => {
  if (!isValidElement<{ style?: CSSProperties }>(element)) return element;

  return cloneElement(element, {
    style: {
      ...element.props.style,
      flexWrap: "nowrap",
      minWidth: 0,
      whiteSpace: "nowrap",
    },
  });
};

const stopControlPropagation = (event: { stopPropagation: () => void }) => {
  event.stopPropagation();
};

export const SelectionHeader = (props: HeaderContext<RowData, unknown>) => {
  const { table } = props;
  const checked = table.getIsAllRowsSelected();
  const isIndeterminate = !checked && table.getIsSomeRowsSelected();
  const Indicator = isIndeterminate ? Minus : Check;

  return (
    <Checkbox
      checked={isIndeterminate ? "indeterminate" : checked}
      aria-label="Select all"
      icon={<Indicator size={12} strokeWidth={3} aria-hidden />}
      onClick={stopControlPropagation}
      onCheckedChange={(details) => table.toggleAllRowsSelected(details.checked === true)}
    />
  );
};

export const SelectionCell = (props: CellContext<RowData, unknown>) => {
  const { row, column } = props;
  const { selectedRowIds } = column.columnDef.meta as DataTableColumnMeta;

  return (
    <Checkbox
      checked={Boolean(selectedRowIds?.[row.id])}
      aria-label="Select row"
      icon={<Check size={12} strokeWidth={3} aria-hidden />}
      onClick={stopControlPropagation}
      onCheckedChange={(details) => row.toggleSelected(details.checked === true)}
    />
  );
};

const mergeRowActions = (rowActions: DataTableRowAction[], dynamicActions: DataTableRowAction[]) => {
  const dynamicLabels = new Set(dynamicActions.map((action) => action.label));
  return [...dynamicActions, ...rowActions.filter((action) => !dynamicLabels.has(action.label))];
};

export const RowActionsCell = (props: CellContext<RowData, unknown>) => {
  const { row, column } = props;
  const { rowActions: actions = [], getRowActions: getActions } = column.columnDef.meta as DataTableColumnMeta;
  const resolvedActions = mergeRowActions(actions, getActions?.(row.original) ?? []);

  if (resolvedActions.length === 0) return null;

  return (
    <ResourceActionMenu
      actions={resolvedActions.map((action) => ({
        key: action.label,
        label: action.label,
        icon: action.icon,
        isDestructive: action.destructive,
        onClick: () => action.onSelect(row.original),
      }))}
    >
      <Button
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        aria-label="Row actions"
        onClick={stopControlPropagation}
      >
        <ChevronDown size={14} aria-hidden />
      </Button>
    </ResourceActionMenu>
  );
};

interface FormattedCellProps {
  value: unknown;
  wrapRows: boolean;
  search?: string;
}

const HighlightedCellContent = (props: { content: ReactNode; query: string }) => {
  const { content, query } = props;
  if (typeof content === "string" || typeof content === "number")
    return <HighlightedText text={String(content)} query={query} />;
  if (Array.isArray(content))
    return content.map((child, index) => <HighlightedCellContent key={index} content={child} query={query} />);
  if (isValidElement<{ children?: ReactNode }>(content) && content.props.children !== undefined)
    return cloneElement(content, {
      children: <HighlightedCellContent content={content.props.children} query={query} />,
    });
  return content;
};

const FormattedCell = (props: FormattedCellProps) => {
  const { value, wrapRows, search = "" } = props;
  const displayValue = formatDisplayValue(value);

  if (isValidElement(displayValue)) {
    return (
      <span className="pstdio-table-formatted-cell pstdio-table-custom-cell" data-wrap={wrapRows || undefined}>
        <HighlightedCellContent content={wrapRows ? displayValue : toSingleLineElement(displayValue)} query={search} />
      </span>
    );
  }

  return (
    <div className="pstdio-table-formatted-cell" data-wrap={wrapRows || undefined}>
      <HighlightedCellContent content={displayValue} query={search} />
    </div>
  );
};

interface DataCellProps {
  columnLabel: string;
  renderer?: DataTableColumnRenderer;
  value: unknown;
  wrapRows: boolean;
  search?: string;
}

const DataCell = (props: DataCellProps) => {
  const { columnLabel, renderer, value, wrapRows, search } = props;

  if (renderer?.type === "image")
    return <DataTableImageCell columnLabel={columnLabel} renderer={renderer} value={value} search={search} />;

  if (renderer?.type === "sparkline" || renderer?.type === "bar-chart")
    return <DataTableChartCell value={value} renderer={renderer} label={columnLabel} />;

  if (renderer?.type === "json") return <JsonCell columnLabel={columnLabel} value={value} search={search} />;

  if (renderer?.type === "badge" && ["string", "number", "boolean"].includes(typeof value)) {
    return (
      <DataTableBadgeCell value={value as string | number | boolean} search={search} categories={renderer.categories} />
    );
  }

  if (renderer?.type === "diff" && isDataTableDiffValue(value))
    return <DataTableDiffCell value={value} search={search} />;

  if (renderer?.type === "path" && typeof value === "string" && !wrapRows)
    return <DataTablePathCell value={value} search={search} />;

  if (renderer?.type === "date") {
    if (formatDataTableRelativeDate(value)) return <DataTableDateCell value={value as string} search={search} />;
  }

  if (renderer?.type === "color-scale") {
    const color = resolveColorScaleValue(value, renderer.stops);
    if (color && typeof value === "number") return <ColorScaleCell value={value} search={search} />;
  }

  if (renderer?.type === "categorical-color") {
    const color = resolveCategoricalColor(value, renderer.categories);
    if (color) {
      return (
        <CategoricalColorCell>
          <FormattedCell value={value} wrapRows={wrapRows} search={search} />
        </CategoricalColorCell>
      );
    }
  }

  return <FormattedCell value={value} wrapRows={wrapRows} search={search} />;
};

export const RowIndexCell = (props: CellContext<RowData, number>) => {
  const { getValue } = props;
  return <span className="pstdio-table-row-order">{getValue()}</span>;
};

export const ColumnDataCell = (props: CellContext<RowData, unknown>) => {
  const { column, getValue } = props;
  const { renderer, wrapRows = false, search } = column.columnDef.meta as DataTableColumnMeta;
  return (
    <DataCell columnLabel={column.id} renderer={renderer} value={getValue()} wrapRows={wrapRows} search={search} />
  );
};

export const ColumnHeader = (props: HeaderContext<RowData, unknown>) => {
  const { column } = props;
  const { headerLabel, headerIcon, columnDescription } = column.columnDef.meta as DataTableColumnMeta;
  return (
    <span className="pstdio-table-header-text">
      {headerIcon}
      <span className="pstdio-table-header-caption">{headerLabel}</span>
      {columnDescription ? (
        <Tooltip content={columnDescription}>
          <Button
            data-size="xs"
            data-variant="ghost"
            data-icon="true"
            className="pstdio-table-column-help"
            aria-label={`About ${headerLabel}`}
          >
            <CircleHelp size={12} aria-hidden />
          </Button>
        </Tooltip>
      ) : null}
    </span>
  );
};
