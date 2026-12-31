import type { Localizable } from "../l10n";
import type { ViewPresentation } from "../view-presentation";
import type { ActionBarViewBody } from "./action-bar";
import type { ChatRendererContribution } from "./chat-renderer";
import type { CommandRef } from "./commands";
import type { ExtensionPanelRegion } from "./composition";
import type { RendererCallback } from "./context";
import type { ContributionDefinition, ModeRef, PageRef, ResourceKindRef, ViewRef } from "./contribution-identity";
import type { KanbanRendererContribution, WebviewContribution, WhenExpression } from "./contributions";
import type { ControlsRendererContribution } from "./controls";
import type { DataTableRendererContribution } from "./data-table-renderer";
import type { FileRendererContribution } from "./file-renderer";
import type { JsonObject, Struct } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { PageSlotRef } from "./pages";
import type { RendererEventReference } from "./renderer-base";
import type { ResourceBinding } from "./resource-binding";
import type { ResourceListRendererContribution } from "./resource-list-renderer";
import type { TreeRendererContribution } from "./tree-renderer";

type NativeViewBody<Kind extends string, Definition> = {
  readonly kind: Kind;
  readonly resourceKind?: ResourceKindRef;
} & Omit<Definition, "title" | "icon" | "resourceKind">;

export type WebviewViewBody = { readonly kind: "webview" } & WebviewContribution;
export type TreeViewBody = NativeViewBody<"tree", TreeRendererContribution>;
export type FileViewBody = NativeViewBody<"file", FileRendererContribution>;
export type ControlsViewBody = NativeViewBody<"controls", ControlsRendererContribution>;
export type KanbanViewBody = NativeViewBody<"kanban", KanbanRendererContribution>;
export type ResourceListViewBody = NativeViewBody<"resourceList", ResourceListRendererContribution>;
export type DataTableViewBody = NativeViewBody<"dataTable", DataTableRendererContribution>;
export type ChatViewBody = NativeViewBody<"chat", ChatRendererContribution>;

/** Serializable launch settings. The host resolves the workspace's ready local execution target. */
export interface TerminalViewSession {
  /** Defaults to the project's default workspace. Must belong to the view's project. */
  readonly workspaceId?: string;
  /** Command and arguments; omitted to use the host's shell. */
  readonly command?: string[];
  readonly env?: Record<string, string>;
}

/** A native PTY presentation owned by its view, independent of the callback invocation. */
export interface TerminalViewBody {
  readonly kind: "terminal";
  readonly resourceKind?: ResourceKindRef;
  readonly session: RendererCallback<JsonObject, TerminalViewSession>;
}

export type ViewBody =
  | ActionBarViewBody
  | TerminalViewBody
  | ChatViewBody
  | WebviewViewBody
  | TreeViewBody
  | FileViewBody
  | ControlsViewBody
  | KanbanViewBody
  | ResourceListViewBody
  | DataTableViewBody
  | TabsViewBody;

/** One section of a view. The host shows its view while the section is selected. */
export interface ViewTab {
  /** Omit this tab when its view belongs to an extension that is not installed. */
  readonly optionalView?: boolean;
  readonly id: string;
  readonly title: Localizable<string>;
  readonly icon?: string;
  readonly view: ViewRef;
}
/** Fixed sections, of which one shows at a time. */
export interface TabsViewBody {
  readonly kind: "tabs";
  readonly tabs: readonly ViewTab[];
  /** The section that opens first. Defaults to the first one. */
  readonly default?: string;
}

export type ViewChild =
  | { kind: "body" }
  /** Parts of a board, list or table's own bar, placed among the view's controls. Space pushes the rest to the end. */
  | { kind: "views" | "filters" | "spacer" }
  /** Comments and changes of the view's resource. They scroll with a document or a form, and sit below other bodies. */
  | { kind: "activity" }
  /** Another view of the extension above or below the body, for the same resource. All of them scroll as one page. */
  | { kind: "include"; view: ViewRef }
  | {
      kind: "live";
      query?: RendererCallback<JsonObject, { content: PlacementTabMenuGroup[] }>;
      refreshEvents?: readonly RendererEventReference[];
    }
  | {
      kind: "panel";
      id: string;
      view: ViewRef;
      side: "left" | "right";
      defaultOpen?: boolean;
      /** Where the button that opens the panel sits. A floating one lies over the body, at the panel's side. */
      toggle?: "header" | "floating";
      /** The width before the user resizes the panel, and how far they can. */
      size?: import("./composition").RegionSize;
    }
  | {
      kind: "action";
      command: CommandRef;
      subject: ResourceKindRef | "selection" | "view";
      icon?: string;
      label?: Localizable<string>;
      /** Give the view's main action the filled button. */
      variant?: "primary";
      /**
       * A floating action lies over the top right corner of the body, or the bottom one when declared after it.
       * A page action joins the page's buttons when the view has a toolbar of its own.
       * A menu action has no button where the view's page or tab has a menu.
       */
      placement?: "header" | "floating" | "page" | "menu";
      layout: import("../view-presentation").ViewNode[];
      when?: { metadata: Record<string, string | number | boolean | null> };
      disabledWhen?: { metadata: Record<string, string | number | boolean | null> };
      disabledReason?: Localizable<string>;
    };
export interface ViewContribution extends ContributionDefinition<"view"> {
  readonly title: Localizable<string>;
  readonly icon?: string;
  /** Controls that follow this live view into its movable menu header. */
  readonly header?: { readonly view: ViewRef };
  readonly content?: ViewChild[];
  readonly presentation?: ViewPresentation;
  readonly body: ViewBody;
}

/**
 * Where navigation appears.
 * - A mode: its entries join that mode's sidebar.
 * - A page: deprecated. Its `content` replaces the sidebar while the page or a page below it is open. Own the entries
 *   with the mode instead, and show what belongs to a resource inside its view with `<Panel>` or `<Include>`.
 */
export type NavigationOwnerRef = ModeRef | PageRef;
export type NavigationTreeSlot = "header" | "content" | "footer";

export interface NavigationItemContribution extends ContributionDefinition<"navigation-item"> {
  readonly owner: NavigationOwnerRef;
  readonly slot?: NavigationTreeSlot;
  readonly label: Localizable<string>;
  readonly icon?: string;
  readonly group?: string;
  readonly when?: WhenExpression;
  readonly action: NavigationTarget;
  /** Show unseen activity for this command's paginated selection of resources. */
  readonly activity?: {
    readonly resourceKind: ResourceKindRef;
    readonly browseHeads: CommandRef;
    readonly refreshEvents?: readonly RendererEventReference[];
    readonly refreshFields?: readonly string[];
  };
}

export interface NavigationTreeContribution extends ContributionDefinition<"navigation-tree"> {
  readonly owner: NavigationOwnerRef;
  /** Stay inactive while a foreign owner extension is absent; local or present-owner typos still fail. */
  readonly optionalOwner?: boolean;
  readonly slot?: NavigationTreeSlot;
  readonly view: ViewRef;
  /** Stay inactive while the foreign view provider is absent; local or present-provider typos still fail. */
  readonly optionalView?: boolean;
  /** Project-scoped trees read without a selected resource. Defaults to selection. */
  readonly resourceScope?: "project" | "selection";
}

/**
 * Initial presence of a static placement inside its owner scope.
 * - "fixed": deprecated alias for "open". Use "open" for closable tabs.
 * - "open": open when the owner has no saved state; the user may close it.
 * - "closed": closed until the user opens it (for example through the Add panel).
 * A saved user choice wins on the next visit. Chrome placements stay visible with their owner.
 */
export type PlacementPresence = "fixed" | "open" | "closed";

export type PlacementItem =
  | { readonly kind: "view"; readonly view: ViewRef; readonly presence: PlacementPresence }
  | { readonly kind: "binding"; readonly binding: ResourceBinding };

export type PlacementMountStrategy = "active" | "keep-mounted";

export interface PlacementTabMenuRow {
  readonly actionLayout?: import("../view-presentation").ViewNode[];
  readonly id: string;
  readonly label: Localizable<string>;
  readonly icon?: string;
  readonly iconColor?: string;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly action?: NavigationTarget;
}

export interface PlacementTabMenuGroup {
  readonly id: string;
  readonly label?: Localizable<string>;
  readonly rows: readonly PlacementTabMenuRow[];
}

export interface PlacementTabSnapshot extends Struct {
  readonly tooltip?: Localizable<string>;
  readonly label?: Localizable<string>;
  readonly icon?: string;
  readonly indicator?: {
    readonly icon: string;
    readonly color?: string;
    readonly label?: Localizable<string>;
  };
}

export interface PlacementTabPresentation {
  readonly query: RendererCallback<JsonObject, PlacementTabSnapshot>;
  readonly refreshEvents?: readonly RendererEventReference[];
}

export interface PlacementPresentation {
  readonly mountStrategy?: PlacementMountStrategy;
  readonly hiddenByDefault?: boolean;
  readonly headerBorderBottom?: boolean;
  readonly tab?: PlacementTabPresentation;
}

export interface PlacementContribution extends ContributionDefinition<"placement">, PlacementPresentation {
  /** Previous page-slot owners. Saved tabs and existing links use this placement instead. */
  readonly replaces?: readonly PageSlotRef[];
  readonly mode: ModeRef;
  readonly item: PlacementItem;
  readonly region: ExtensionPanelRegion;
  readonly order?: number;
  /** Regions whose Add menu and default placeholder offer this placement. */
  readonly addableIn?: readonly ExtensionPanelRegion[];
  /** @deprecated Use addableIn. This legacy value scopes Add choices, never tab movement. */
  readonly movableTo?: readonly ExtensionPanelRegion[];
}

export interface ViewMenuContribution extends ContributionDefinition<"view-menu"> {
  readonly owner: ViewRef;
  readonly view: ViewRef;
  readonly side: "left" | "right" | "bottom";
  readonly group?: string;
  readonly placement?: "first" | "default" | "last";
  readonly hostTreeHeader?: "default" | "none";
  readonly hostTreeFooter?: "default" | "none";
}
