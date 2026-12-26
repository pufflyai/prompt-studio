import type {
  CommandRef,
  Localizable,
  NavigationTarget,
  ParamObjectSchema,
  ResourceRef,
  Struct,
} from "@pstdio/sdk/extensions";
import type { InternalWorkbenchExtensionMetadata as WorkbenchExtensionMetadata } from "../host/internal-workbench-extension-metadata";

export type ExtensionTreeRendererRecord = NonNullable<WorkbenchExtensionMetadata["treeRenderers"]>[number];
export type ExtensionTreeViewRecord =
  | WorkbenchExtensionMetadata["panels"][number]
  | NonNullable<WorkbenchExtensionMetadata["panels"][number]["panelMenus"]>[number];

export type ExtensionTreeResource = ResourceRef;

export type ExtensionTreeTarget = NavigationTarget;

export interface ExtensionTreeAction {
  actionLayout?: import("@pstdio/sdk/extensions").ViewNode[];
  id: string;
  label?: Localizable<string>;
  icon?: string;
  command?: CommandRef<Struct, unknown>;
  params?: Struct;
  input?: ParamObjectSchema;
  inputPresentation?: import("@pstdio/sdk/extensions").TreeAction["inputPresentation"];
  copyText?: string;
  submitLabel?: string;
  when?: string;
  disabled?: boolean;
}

export interface ExtensionTreeSectionEmptyState {
  title: Localizable<string>;
  description?: Localizable<string>;
  icon?: string;
}

export type ExtensionTreeNodeRowVariant = "empty-state" | "file";

export interface ExtensionTreeNode {
  id: string;
  label: Localizable<string>;
  icon?: string;
  iconColor?: string;
  /** Subdued foreground without disabling row actions or navigation. */
  tone?: "default" | "muted";
  fileName?: string;
  showContextMenuTrigger?: boolean;
  badge?: import("@pstdio/sdk/extensions").TreeNode["badge"];
  tags?: import("@pstdio/sdk/extensions").TreeNode["tags"];
  iconTooltip?: string;
  tooltip?: string;
  resource?: ExtensionTreeResource;
  target?: ExtensionTreeTarget;
  rowVariant?: ExtensionTreeNodeRowVariant;
  actions?: ExtensionTreeAction[];
  contextMenuActions?: ExtensionTreeAction[];
  collapsible?: boolean;
  disabled?: boolean;
  selected?: boolean;
  children?: ExtensionTreeNode[];
  nextCursor?: string;
  description?: string;
  contextValue?: string;
  hiddenByDefault?: boolean;
  canHide?: boolean;
  canDrag?: boolean;
  canDrop?: boolean;
  metadata?: import("@pstdio/sdk/extensions").TreeNode["metadata"];
  canReorder?: boolean;
}

export interface ExtensionTreeSection {
  id: string;
  label?: Localizable<string>;
  actions?: ExtensionTreeAction[];
  collapsible?: boolean;
  /** Start this dynamic group open until the user collapses it. */
  defaultExpanded?: boolean;
  /** Render each top-level group as its own section. Pages share a cursor and extend groups by id. */
  groupsAsSections?: boolean;
  emptyState?: ExtensionTreeSectionEmptyState;
  nodes: ExtensionTreeNode[];
  nextCursor?: string;
  hiddenByDefault?: boolean;
  canHide?: boolean;
}

export interface TargetCommandArgs {
  commandId: string;
  nodeId?: string;
  params?: Record<string, unknown>;
  resource?: ExtensionTreeResource;
  treeId: string;
}
