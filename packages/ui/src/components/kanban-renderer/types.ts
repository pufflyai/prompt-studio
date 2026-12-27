import type { ReactNode } from "react";
import type { CollectionSavedView, CollectionViewsSource } from "../collection-view/collection-view-types";

export type ViewMode = "board" | "list";

export const NO_GROUPING = "none";

export interface EnumOption {
  value: string;
  label: string;
  color?: string;
  icon?: string | null;
  note?: string;
  onNoteClick?: () => void;
  canCreate?: boolean;
  contextMenuActions?: Array<{
    icon?: ReactNode;
    actionLayout?: import("@pstdio/sdk/extensions").ViewNode[];
    id: string;
    label: string;
    disabled?: boolean;
    onAction: () => void;
  }>;
}

/**
 * Reactive options source for enum / enum-multi attributes. Mirrors React's
 * useSyncExternalStore contract so a contribution can hand its options off as
 * a live collection (e.g. a project-scoped resource) instead of a frozen
 * array, and the renderer subscribes to it the same way it subscribes to rows.
 */
export interface EnumOptionsSource {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => EnumOption[];
}

export type EnumOptions = EnumOption[] | EnumOptionsSource;

export type AttributeType =
  | { kind: "enum"; options: EnumOptions }
  | { kind: "enum-multi"; options: EnumOptions }
  | { kind: "boolean"; legacyValues?: Record<string, boolean> }
  | { kind: "string" }
  | { kind: "date" }
  | { kind: "number" }
  | { kind: "user" };

export const isEnumOptionsSource = (options: EnumOptions): options is EnumOptionsSource => !Array.isArray(options);

export type AttributeKind = AttributeType["kind"];

// Keep the display and badge contracts below aligned with
// pst-api-contracts/src/extension-kernel/types/kanban-renderer.ts. This published
// package cannot import the private contracts package, so it owns a structural copy.
export type AttributeDisplayDescriptor =
  | { kind: "badge-list"; itemsAttributeId: string }
  /** Plain text instead of a badge, for strings, numbers, dates and people. In a list, `lead` gives it a column before the title and `title` a muted place
   * after it. Boards show every position with the card's other properties. Defaults to `end`. */
  | { kind: "text"; position?: "lead" | "title" | "end"; width?: number };

type CollectionBadgeJsonValue =
  | string
  | number
  | boolean
  | null
  | CollectionBadgeJsonValue[]
  | CollectionBadgeJsonObject;

interface CollectionBadgeJsonObject {
  [key: string]: CollectionBadgeJsonValue;
}

export interface CollectionBadgeResource {
  icon?: string;
  iconColor?: string;
  iconLabel?: string;
  type: string;
  id: string;
  projectId?: string;
  label?: string;
  extensionId?: string;
  metadata?: CollectionBadgeJsonObject;
}

export interface CollectionBadgeItem {
  id: string;
  label: string;
  icon?: string;
  color?: string;
  tooltip?: string;
  resource?: CollectionBadgeResource;
}

export interface AttributeDescriptor {
  id: string;
  label: string;
  type: AttributeType;
  filterable?: boolean;
  groupable?: boolean;
  sortable?: boolean;
  displayable?: boolean;
  editable?: boolean;
  display?: AttributeDisplayDescriptor;
  render?: (value: unknown, row: KanbanRendererRow) => ReactNode;
  compare?: (a: unknown, b: unknown) => number;
}

/**
 * Reactive source for an entire attribute schema. Mirrors React's
 * useSyncExternalStore contract so consumers (e.g. the workbench's
 * kanban-renderer bridge) can subscribe and re-resolve when the schema changes
 * — letting a contribution add/remove/edit attributes at runtime without
 * re-registering.
 */
export interface AttributesSource {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => AttributeDescriptor[];
}

export const isAttributesSource = (
  attributes: AttributeDescriptor[] | AttributesSource,
): attributes is AttributesSource => !Array.isArray(attributes);

export interface KanbanRendererRow {
  icon?: string;
  /** Lists make the row stand out, such as an unread message. */
  emphasized?: boolean;
  children?: KanbanRendererRow[];
  id: string;
  title: string;
  /**
   * Optional navigation handle. When set, the renderer's default click handler
   * routes through the contribution's onRowClick (which typically opens the
   * resource via the workbench).
   */
  resource?: unknown;
  attributes: Record<string, unknown>;
}

/** Board display settings. Order lives in the view's sorts. */
export interface KanbanRendererSettings {
  viewMode: ViewMode;
  columnGrouping: string | typeof NO_GROUPING;
  rowGrouping: string | typeof NO_GROUPING;
  /** Omitted or null disables lanes. The extension lane requires explicit selection. */
  swimlanes?: { field: string; values?: string[] } | "extension" | null;
  /** Resource lists only: further grouping levels below `columnGrouping`, outermost first. */
  subGroupings?: string[];
  displayProperties: string[];
  showChildren?: boolean;
}

export type KanbanRendererSavedView = CollectionSavedView<KanbanRendererSettings>;

export type KanbanRendererCreateFieldType =
  | "text"
  | "longtext"
  | "markdown"
  | "number"
  | "boolean"
  | "select"
  | "multi-select"
  | "files";

export interface KanbanRendererCreateField {
  id: string;
  label: string;
  description?: string;
  placeholder?: string;
  type: KanbanRendererCreateFieldType;
  required?: boolean;
  defaultValue?: unknown;
  options?: EnumOption[];
  /** `files` fields only. */
  multiple?: boolean;
  accept?: string;
}

/** Chrome copy is supplied by the caller so the dialog ships no strings of its own. */
export interface KanbanRendererCreateLabels {
  cancel: string;
  properties: string;
  submitError: string;
  removeFile: string;
  submitWithoutOpening?: string;
}

export interface KanbanRendererCreateRowConfig {
  /** Run the creation command directly when it owns its own form. Defaults to inline. */
  presentation?: "inline" | "command";
  title: string;
  submitLabel: string;
  fields: KanbanRendererCreateField[];
  labels: KanbanRendererCreateLabels;
}

export interface KanbanRendererPendingCreation {
  key: symbol;
  columnId: string;
  title: string;
  unconfirmed: boolean;
}

export interface KanbanRendererCreateSubmission {
  /** Called when the owner has accepted the submission and can retain it after the form closes. */
  onAdmitted?(): void;
  /** Called when the attempt to open the saved row finishes. */
  onOpenSettled?(): void;
  canOpenCreatedRow?(): boolean;
  onDiscard?(): void;
  onAttachmentSaved?(file: File): void;
  /** Also runs when a separate confirmation read eventually succeeds. */
  onSettled?(attachmentError?: unknown): void;
  columnId: string;
  columnAttributeId?: string;
  /** Declared field values, excluding `files` fields — those arrive as `files`. */
  values: Record<string, unknown>;
  /** Every editable attribute the user set, keyed by attribute id. */
  attributeValues: Record<string, unknown>;
  files: File[];
  /** Defaults to opening the created row. False keeps the current board visible. */
  openCreatedRow?: boolean;
}

export const DEFAULT_KANBAN_RENDERER_SETTINGS: KanbanRendererSettings = {
  viewMode: "board",
  columnGrouping: NO_GROUPING,
  rowGrouping: NO_GROUPING,
  displayProperties: [],
};

/**
 * Look up an attribute by id from a contribution-provided descriptor list.
 * Returns undefined for the "none" grouping or unknown ids.
 */
export const findAttribute = (attributes: AttributeDescriptor[], id: string | undefined) => {
  if (!id || id === NO_GROUPING) return undefined;
  return attributes.find((attribute) => attribute.id === id);
};

export type KanbanRendererViewsSource = CollectionViewsSource<KanbanRendererSettings>;
