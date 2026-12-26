import type { ComponentType, ReactNode } from "react";
import type {
  ListRowAction,
  ListRowActionContext,
  ListRowActionMenuItem,
  ListRowItem,
  ListRowNavigationIntent,
  ListRowVariant,
} from "../list-row/list-row.types";
import type { TreeListPagination } from "./tree-list-page-boundary";

export type TreeListNavigationIntent = ListRowNavigationIntent;
export type TreeListActionContext = ListRowActionContext;
export type TreeListActionMenuItem = ListRowActionMenuItem;
export type TreeListAction = ListRowAction;
export type TreeListNodeRowVariant = Extract<ListRowVariant, "empty-state" | "file">;

export interface TreeListInlineInput {
  ariaLabel: string;
  defaultValue?: string;
  placeholder?: string;
  returnFocusId?: string;
  onCommit(value: string): Promise<void> | void;
  onCancel?(): void;
}

/** Tree node data rendered by `TreeList`; extends the row API used by `ListRow`. */
export type TreeListNode = ListRowItem & {
  id: string;
  /** False keeps group children visible without a collapse control. */
  collapsible?: boolean;
  /** Opaque host scope passed to a configurable move policy. */
  moveScope?: string;
  children?: TreeListNode[];
  /** Automatically fetch more children when their visible end is reached. */
  pagination?: TreeListPagination;
  /** Per-node visual row variant. Used for non-interactive placeholder rows. */
  rowVariant?: TreeListNodeRowVariant;
  inlineInput?: TreeListInlineInput;
  showContextMenuTrigger?: boolean;
  hiddenByDefault?: boolean;
  /** Opt in to the tree-customization (hide/show) menu. Items are non-hideable unless this is true. */
  canHide?: boolean;
  /** Opt out of reordering while keeping the node visible in its group. */
  canReorder?: boolean;
  /** Allow this node to be moved to another tree location. */
  canDrag?: boolean;
  /** Allow movable nodes to be dropped on this node. */
  canDrop?: boolean;
  /** Whether owner-handled sibling drops change row order. Defaults to canReorder. */
  reorderPreview?: boolean;
};

/** Top-level tree section with optional header, actions, empty state, and child nodes. */
export interface TreeListSection {
  id: string;
  /** Opaque host scope passed to a configurable move policy. */
  moveScope?: string;
  label?: string;
  icon?: ReactNode;
  /** Names a section without a visible header in the customize menu. */
  menuLabel?: string;
  collapsible?: boolean;
  actions?: TreeListAction[];
  contextMenuItems?: TreeListActionMenuItem[];
  inlineInput?: TreeListInlineInput;
  emptyState?: ReactNode;
  nodes: TreeListNode[];
  /** Automatically fetch more siblings when this section's visible end is reached. */
  pagination?: TreeListPagination;
  hiddenByDefault?: boolean;
  /** Opt in to the tree-customization (hide/show) menu. Sections are non-hideable unless this is true. */
  canHide?: boolean;
  /** Opt out of reordering while keeping the section visible in its group. */
  canReorder?: boolean;
}

/** Navigation payload emitted when a navigable tree node is activated. */
export interface TreeListNavigateEvent {
  sectionId: string;
  nodeId: string;
  node: TreeListNode;
  intent?: TreeListNavigationIntent;
}

/** Props passed to the host-provided tree link component. */
export interface TreeListLinkProps {
  to: string;
  children: ReactNode;
}

export type TreeListLinkComponent = ComponentType<TreeListLinkProps>;
