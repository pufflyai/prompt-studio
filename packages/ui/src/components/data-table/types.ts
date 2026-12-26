import type {
  DataTableRendererChartOptions,
  DataTableRendererChartValue,
  DataTableRendererImageOptions,
  DataTableRendererSettings,
  ViewFilterGroup,
  ViewNode,
  ViewSort,
} from "@pstdio/sdk/extensions";
import type { ReactNode } from "react";
import type { CollectionPageControl } from "../collection-view/collection-page";
import type { CollectionSavedView, CollectionViewsSource } from "../collection-view/collection-view-types";

/** Display settings saved with a table view: grouping, row numbers, wrapping, statistics, and columns. */
export type DataTableSettings = DataTableRendererSettings;
export type DataTableSavedView = CollectionSavedView<DataTableSettings>;
export type DataTableViewsSource = CollectionViewsSource<DataTableSettings>;
/** How filters and sorts compare a column. Without it the type is inferred from the values. */
export type DataTableColumnType = "string" | "number" | "boolean" | "date";

export type ColumnType = "boolean" | "date" | "number" | "string" | "unknown";

export type RowData = Record<string, unknown>;

export type DisplayValue = { display: ReactNode; sortValue?: unknown };

export interface DataTableThemeColor {
  light: string;
  dark: string;
  foreground?: {
    light: string;
    dark: string;
  };
}

export interface DataTableColorScaleStop {
  value: number;
  color: DataTableThemeColor;
}

export type DataTableCategoricalValue = string | number | boolean | null;

export interface DataTableCategoricalColor {
  value: DataTableCategoricalValue;
  color: DataTableThemeColor;
}

export type DataTableBadgePalette =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "teal"
  | "blue"
  | "cyan"
  | "purple"
  | "pink";

export interface DataTableBadgeCategory {
  value: DataTableCategoricalValue;
  palette: DataTableBadgePalette;
}

/** A cell value for the `diff` renderer. Sorting and filtering use the total number of changed lines. */
export interface DataTableDiffValue {
  additions: number;
  deletions: number;
}

export type DataTableChartValue = DataTableRendererChartValue;

export type DataTableColumnRenderer =
  | DataTableRendererChartOptions
  /** Shows image thumbnails sized to the row height, with a larger preview on click. */
  | DataTableRendererImageOptions
  | { type: "json" }
  | { type: "color-scale"; stops: DataTableColorScaleStop[] }
  | { type: "categorical-color"; categories: DataTableCategoricalColor[] }
  /** Shows the value as a badge. Values without a category use the gray palette. */
  | { type: "badge"; categories?: DataTableBadgeCategory[] }
  /** Shows a `DataTableDiffValue` as added and deleted line counts. Other values render as text. */
  | { type: "diff" }
  /** Shows a date string relative to now, with the full date on hover. */
  | { type: "date" }
  /** Truncates a long path in the middle and shows the full path on hover and focus. */
  | { type: "path" };

export type DataTableColumnStat =
  | { type: "unique" }
  | { type: "histogram"; bins?: number }
  | { type: "top-values"; limit?: number };

export interface DataTableSelectionAction {
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  onSelect: (rows: RowData[]) => void;
}

export interface DataTableRowAction {
  actionLayout?: ViewNode[];
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  onSelect: (row: RowData) => void;
}

export interface DataTableCellContext {
  row: RowData;
  rowId: string;
  columnId: string;
  value: unknown;
}

export interface DataTableCellContextAction {
  actionLayout?: ViewNode[];
  /** Start actions requiring a browser user gesture before the menu closes. */
  runOnSelect?: boolean;
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  onSelect: (context: DataTableCellContext) => void;
}

export type DataTableEditModeAlignment = "left" | "center" | "right" | null;

export interface DataTableEditModeColumn {
  id: string;
  label: string;
  alignment: DataTableEditModeAlignment;
}

export interface DataTableEditModeCellEditorProps {
  context: DataTableCellContext;
  value: string;
  onChange: (value: string) => void;
}

export type DataTableEditTarget =
  | { kind: "cell"; rowId: string; columnId: string; value: string }
  | { kind: "header"; columnId: string; value: string };

export interface DataTableEditDraft {
  update?(value: string): void;
  /** Refuse dismissal when the draft has already entered a save owned by this editor. */
  cancel?(): boolean;
  commit(value: string): void;
  dispose(): void;
}

export interface DataTableEditModeConfig {
  columns: DataTableEditModeColumn[];
  onDataChange: (data: RowData[]) => void;
  onColumnsChange: (columns: DataTableEditModeColumn[]) => void;
  isCellEditable?: (context: DataTableCellContext) => boolean;
  renderHeader?: (column: DataTableEditModeColumn) => ReactNode;
  renderCell?: (context: DataTableCellContext) => ReactNode;
  renderCellEditor?: (props: DataTableEditModeCellEditorProps) => ReactNode;
  /** Capture the backing source when an edit opens, so Save can merge its original intent. */
  createDraft?: (target: DataTableEditTarget) => DataTableEditDraft;
}

export interface DataTableParts {
  toolbar: ReactNode;
  content: ReactNode;
  pagination: ReactNode;
}

export interface DataTableProps {
  /** Compose the live table controls, grid and pagination in any order. */
  children?: (parts: DataTableParts) => ReactNode;
  onSelectedRowsChange?: (rows: Record<string, unknown>[]) => void;
  /** Provider-filtered page. Omit for the full-result client-side view. */
  page?: CollectionPageControl;
  data: RowData[];
  editMode?: DataTableEditModeConfig;
  isReadOnly?: boolean;
  noBorder?: boolean;
  fullWidth?: boolean;
  initialPageSize?: number;
  pageSizeOptions?: number[];
  selectionMode?: "none" | "multiple";
  selectionActions?: DataTableSelectionAction[];
  rowActions?: DataTableRowAction[];
  getRowActions?: (row: RowData) => DataTableRowAction[];
  compactHeaders?: Partial<Record<string, string>>;
  getRowId?: (row: RowData, index: number) => string;
  toolbarStorageKey?: string;
  /** Omit the built-in view bar when the caller provides its own page controls. */
  showToolbar?: boolean;
  /** Controlled search for a full-result table; provider pages own their search. */
  search?: { value: string; onValueChange: (value: string) => void };
  itemLabel?: string;
  toolbarActions?: ReactNode;
  contentPlaceholder?: ReactNode;
  defaultSettings?: Partial<DataTableSettings>;
  defaultFilter?: ViewFilterGroup;
  defaultSorts?: ViewSort[];
  /** Shared saved views. Without it the table offers its default views only. */
  viewsSource?: DataTableViewsSource;
  defaultViews?: DataTableSavedView[];
  defaultActiveViewId?: string;
  enableRowActivation?: boolean;
  getCellContextMenuActions?: (context: DataTableCellContext) => DataTableCellContextAction[];
  onCSVUpload?: (csv: string) => Promise<void>;
  onCSVDownload?: (scenarios: string[]) => void;
  /** Columns that never show. Use `defaultSettings.hiddenColumns` for columns viewers can turn on. */
  hiddenColumns?: string[];
  onRowClick?: (row: RowData) => void;
  isRowInteractive?: (row: RowData) => boolean;
  activeRowId?: string | null;
  columnIcons?: Partial<Record<string, ReactNode>>;
  columnDescriptions?: Partial<Record<string, string>>;
  columnStats?: Partial<Record<string, DataTableColumnStat>>;
  columnRenderers?: Partial<Record<string, DataTableColumnRenderer>>;
  columnTypes?: Partial<Record<string, DataTableColumnType>>;
  /** Columns offered under Grouping in the Display menu. */
  groupableColumns?: string[];
  /** Columns offered in Filter. Omit to allow every column; an empty list disables column filters. */
  filterableColumns?: string[];
}
