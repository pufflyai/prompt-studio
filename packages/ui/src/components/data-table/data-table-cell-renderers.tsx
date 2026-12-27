import { Icon as ChakraIcon, chakra, IconButton, Text } from "@chakra-ui/react";
import type { CellContext, HeaderContext } from "@tanstack/react-table";
import { Check, CircleHelp, Ellipsis, Minus } from "lucide-react";
import { type CSSProperties, cloneElement, isValidElement, type ReactNode } from "react";
import { Checkbox } from "@/components/primitives/checkbox";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { HighlightedText } from "../collection-view/highlighted-text";
import { ListRow } from "../list-row/list-row";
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

  return (
    <Checkbox
      checked={isIndeterminate ? "indeterminate" : checked}
      aria-label="Select all"
      icon={<ChakraIcon as={isIndeterminate ? Minus : Check} boxSize="12px" strokeWidth="3" />}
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
      icon={<ChakraIcon as={Check} boxSize="12px" strokeWidth="3" />}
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
    <Menu.Root>
      <Menu.Trigger asChild>
        <IconButton aria-label="Row actions" size="2xs" variant="ghost" onClick={stopControlPropagation}>
          <ChakraIcon as={Ellipsis} boxSize="14px" />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content zIndex="popover" bg="bg">
            {resolvedActions.map((action) => (
              <Menu.Item key={action.label} value={action.label} asChild>
                <ListRow
                  asChild
                  variant="full-width"
                  tone={action.destructive ? "danger" : "default"}
                  label={action.label}
                  icon={action.icon}
                  actionLayout={action.actionLayout}
                  onClick={stopControlPropagation}
                  onActivate={() => action.onSelect(row.original)}
                />
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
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
      <chakra.span
        display="inline-flex"
        maxWidth="full"
        minW="0"
        overflow={wrapRows ? "visible" : "hidden"}
        overflowWrap={wrapRows ? "anywhere" : undefined}
        whiteSpace={wrapRows ? "normal" : "nowrap"}
      >
        <HighlightedCellContent content={wrapRows ? displayValue : toSingleLineElement(displayValue)} query={search} />
      </chakra.span>
    );
  }

  return (
    <Text
      maxWidth="full"
      overflow={wrapRows ? "visible" : "hidden"}
      overflowWrap={wrapRows ? "anywhere" : undefined}
      textOverflow={wrapRows ? undefined : "ellipsis"}
      textStyle="paragraph/S/regular"
      whiteSpace={wrapRows ? "normal" : "nowrap"}
    >
      <HighlightedCellContent content={displayValue} query={search} />
    </Text>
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
  return (
    <chakra.span display="block" textStyle="paragraph/S/regular" textAlign="center">
      {getValue()}
    </chakra.span>
  );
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
    <chakra.span display="inline-flex" alignItems="center" gap="4px" minW="0" maxW="full" overflow="hidden">
      {headerIcon}
      <chakra.span overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap">
        {headerLabel}
      </chakra.span>
      {columnDescription ? (
        <Tooltip content={columnDescription}>
          <ChakraIcon
            as={CircleHelp}
            aria-label={`About ${headerLabel}`}
            boxSize="12px"
            color="fg.muted"
            cursor="help"
            flexShrink={0}
            opacity={0.6}
            tabIndex={0}
          />
        </Tooltip>
      ) : null}
    </chakra.span>
  );
};
