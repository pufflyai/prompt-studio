import type { Localizable } from "../l10n";
import type { CommandRef } from "./commands";
import type { ExtensionContextBase } from "./context";
import type { ContributionDefinition, ResourceKindRef } from "./contribution-identity";
import type { MaybePromise } from "./json";
import type { ResourceRef, ViewHierarchyParent } from "./resources";

export const dockedWorkbenchRegions = ["sidenav", "main", "secondary", "side"] as const;
export type DockedWorkbenchRegion = (typeof dockedWorkbenchRegions)[number];
export const extensionPanelRegions = ["main", "secondary", "side"] as const;
export type ExtensionPanelRegion = (typeof extensionPanelRegions)[number];

export interface RegionSize {
  readonly defaultPx?: number;
  readonly minPx?: number;
  readonly maxPx?: number;
}

export interface ResourceMenuSlotDefinition {
  readonly id: string;
  readonly placement: "header-primary" | "header-overflow" | "context-menu";
  readonly label?: Localizable<string>;
  readonly access: "owner" | "public";
  readonly order?: number;
}

/** Something a resource offers in every menu where it appears. The command receives the resource as `ctx.resource`. */
export interface ResourceAction {
  readonly command: CommandRef;
  /** Defaults to the command's title. */
  readonly label?: Localizable<string>;
  readonly icon?: string;
  /** Show the action only while the resource has these metadata values. */
  readonly when?: { readonly metadata: Record<string, string | number | boolean | null> };
  /** Keep the action visible but unavailable while the resource has these metadata values. */
  readonly disabledWhen?: { readonly metadata: Record<string, string | number | boolean | null> };
  readonly disabledReason?: Localizable<string>;
}

export interface ResourceKindDefinition extends ContributionDefinition<"resource-kind"> {
  /** Core resource Activity is absent unless the owner explicitly opts in. */
  readonly activity?: import("../../resource-activity").ResourceActivityCapabilities;
  /** Report ordered positions for meaningful changes and read the associated content. */
  readonly changes?: {
    readonly refreshEvents?: readonly import("./renderer-base").RendererEventReference[];
    readonly heads: CommandRef;
    readonly read: CommandRef;
  };
  /** Owner permission check for Activity operations. A false result denies access. */
  readonly authorizeActivity?: CommandRef;
  /** Read-only owner command accepting ResourceAccessRequest. Only { allowed: true } permits an operation. */
  readonly authorizeAccess?: CommandRef;
  readonly live?: import("../../resource-live").ResourceLiveDefinition;
  /** Return { text: string } with the current resource snapshot for an agent handoff. */
  readonly activityContext?: CommandRef;
  readonly prefix?: string | { readonly $prefix: "project" };
  readonly label?: Localizable<string>;
  readonly icon?: string;
  /**
   * A command of this extension that returns the current reference for an open
   * resource, or null. The host runs it with `ctx.resource` set to the open
   * resource when the page opens and after the extension emits an event, and
   * shows the returned label, icon, and metadata. Keep metadata the page owns,
   * such as a selected document, from `ctx.resource`.
   */
  readonly resolve?: CommandRef;
  /** Resolve params.resources as a bounded ResourceRef[] batch. Return ResourceResolution[] with owner navigation; omit missing resources. */
  readonly resolveMany?: CommandRef;
  /** Claim workspace-relative path prefixes. The owner command receives params.path and params.workspaceId and returns ResourceResolution or null. Longest matching prefix wins. */
  readonly paths?: readonly { readonly prefix: string; readonly resolve: CommandRef }[];
  /** Validate an explicit anchor change. Return ResourceAnchorValidationResult. Must not mutate links. */
  readonly validateAnchors?: CommandRef;
  /** Select related resources for an explicit source open. Return RelatedResourceOpenings using ctx.resource. */
  readonly relatedOpenings?: CommandRef;
}

export interface ResourceHierarchyProvider extends ContributionDefinition<"resource-hierarchy-provider"> {
  resourceKind: ResourceKindRef;
  parent(ctx: ExtensionContextBase, resource: ResourceRef): MaybePromise<ResourceRef | ViewHierarchyParent | null>;
}
