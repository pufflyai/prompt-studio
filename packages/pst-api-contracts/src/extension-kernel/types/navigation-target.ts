import type { CommandRef } from "./commands";
import type { PageRef, StatusBarItemRef } from "./contribution-identity";
import type { FileRendererSectionTarget } from "./file-renderer";
import type { JsonObject } from "./json";
import type { FileSourcePosition, PageOpenIntent, PageParams, PanelRef, ViewLocation } from "./pages";
import type { ResourceRef } from "./resources";

export interface NavigationTargetPage {
  kind: "page";
  page: PageRef;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
  open?: PageOpenIntent;
  /** Present this resource in a panel in its current mode. Cross-mode pages enter their owning mode. Omit for Main. */
  region?: "main" | "side" | "secondary";
  params?: PageParams;
  /** Open this section of a page whose view has tabs. */
  tab?: string;
  parent?: NavigationTargetPage;
  /** Return to this page's remembered Main location, falling back to its landing when that resource is shown elsewhere. */
  intent?: "open" | "restore";
}

/** Change only the invoking viewer. The host captures its identity before executing the action. */
export interface NavigationTargetViewer extends Pick<ViewLocation, "section" | "position"> {
  kind: "viewer";
  operation: "switch" | "replace";
  /** Expected current resource. Omit only for a resource-free Main landing. */
  from?: ResourceRef;
  resource: ResourceRef;
  /** Destination resource page when changing the current Main page content.
   * For command results this is a Main-only hint: captured panel viewers keep
   * their binding and do not navigate Main. The host still guards from/current-viewer identity.
   */
  page?: PageRef;
}

/** Present a single-view page in a host modal without changing Main or browser history. */
export interface NavigationTargetDialog extends Pick<NavigationTargetPage, "page" | "resource" | "params"> {
  kind: "dialog";
}

export interface NavigationTargetPanel {
  kind: "panel";
  panel: PanelRef;
  resource?: ResourceRef;
  open?: PageOpenIntent;
  region?: "main" | "side" | "secondary";
}

/** Open a status-bar item's popover. The item must be visible in the current mode. */
export interface NavigationTargetStatus {
  kind: "status";
  item: StatusBarItemRef;
}

export interface NavigationTargetCommand {
  kind: "command";
  target: {
    command: CommandRef;
    params?: JsonObject;
  };
}

export interface NavigationTargetHref {
  kind: "href";
  href: string;
}

export type NavigationTargetItem =
  | NavigationTargetPage
  | NavigationTargetDialog
  | NavigationTargetPanel
  | NavigationTargetViewer
  | NavigationTargetStatus
  | NavigationTargetCommand
  | NavigationTargetHref;

export interface NavigationTargetCompound {
  kind: "compound";
  targets: readonly (NavigationTargetPage | NavigationTargetPanel)[];
}

export type NavigationTarget = NavigationTargetItem | NavigationTargetCompound;
