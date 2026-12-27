import type { Page } from "../../pagination";
import type { ExtensionPanelRegion } from "./composition";
import type { JsonObject } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { PageOpenIntent } from "./pages";

export interface ResourceResolution {
  resource: ResourceRef;
  target?: Extract<NavigationTarget, { kind: "page" | "panel" | "compound" }>;
}

/** Resolution for a consumer that explicitly supports browser navigation. */
export interface LinkedResourceResolution {
  resource: ResourceRef;
  target?: Extract<NavigationTarget, { kind: "page" | "panel" | "compound" | "href" }>;
}

export interface RelatedResourceOpening {
  readonly resource: ResourceRef;
  /** Only explicit true opens the target automatically. */
  readonly autoOpen?: boolean;
  readonly region: ExtensionPanelRegion;
  /** Defaults to preview. */
  readonly open?: PageOpenIntent;
}

export type RelatedResourceOpenings = readonly RelatedResourceOpening[];

export type ResourceRole = "primary" | "context" | "source" | "result";

export interface ResourceRef {
  /** Personal session/workspace ownership. Other users can see this pointer only. */
  device?: { ownerId: string; id: string; name: string };
  type: string;
  id: string;
  shorthand?: string;
  projectId?: string;
  label?: string;
  icon?: string;
  /** Semantic theme color for the resource icon. */
  iconColor?: string;
  /** Accessible description of the resource icon and its current state. */
  iconLabel?: string;
  extensionId?: string;
  metadata?: JsonObject;
}

export interface ResourceRemovedEvent {
  id: string;
  resource: ResourceRef;
}

export interface ResourceIdentity {
  id: string;
  kind: string;
  shorthand: string;
  aliases: string[];
}

export interface ResourceRenumberedEvent {
  resource: ResourceRef;
  previousShorthand: string;
  shorthand: string;
}

export interface ResourceAnchorQuery {
  resource: ResourceRef;
  direction?: "outgoing" | "incoming" | "both";
  role?: ResourceRole;
  cursor?: string;
  limit?: number;
}

/** @deprecated Use ResourceAnchorQueryPage for a required nullable cursor. */
export interface ResourceAnchorPage {
  items: Array<{ source: ResourceRef; target: ResourceAnchor }>;
  nextCursor?: string;
}

export interface ResourceAnchorChangeEvent {
  id: string;
  projectId: string;
  operation: "add" | "remove";
  items: Array<{ source: ResourceRef; target: ResourceAnchor }>;
}

export interface ResourceAnchorValidationInput {
  operation: "add" | "remove";
  source: ResourceRef;
  target: ResourceRef;
  role: ResourceRole;
}

export type ResourceAnchorValidationResult = { allowed: true } | { allowed: false; reason: string };

export type ResourceAnchorQueryPage = Page<ResourceAnchorPage["items"][number]>;

export interface RelatedResourceQuery extends Omit<ResourceAnchorQuery, "resource"> {
  resources: ResourceRef[];
  /** Restrict the related endpoint before pagination. */
  kind?: string;
  owner?: string;
  excludeKinds?: string[];
}

export interface ExtensionResourcesApi {
  /** Check again just before acting. A previous decision confers no authority. */
  checkAccess?(
    resource: ResourceRef,
    operation: import("./resource-access").ResourceOperation,
  ): Promise<import("./resource-access").ResourceAccessDecision>;
  /** One indexed page of distinct shared project links, deduplicated across directions and selected resources. Maximum 100. Use workspace/session queries for private history. */
  queryRelated(input: RelatedResourceQuery): Promise<Page<ResourceRef>>;
  /** Resolve up to 100 references through enabled owners. Missing resources are omitted. */
  /** Seal the exact committed change represented by content this owner has authorized and read. */
  observeChange?(resource: ResourceRef, stamp: import("../../resource-changes").ChangeStamp): Promise<string>;
  resolveMany(resources: ResourceRef[]): Promise<ResourceResolution[]>;
  resolveMany(resources: ResourceRef[], options: { includeWeb: true }): Promise<LinkedResourceResolution[]>;
  /** Resolve bare-resource navigation through the project's configured public openers. */
  resolveOpenings(resources: ResourceRef[]): Promise<ResourceResolution[]>;
  resolveOpenings(resources: ResourceRef[], options: { includeWeb: true }): Promise<LinkedResourceResolution[]>;
  addAnchors(resource: ResourceRef, anchors: ResourceAnchor[]): Promise<void>;
  removeAnchors(resource: ResourceRef, refs: ResourceRef[]): Promise<void>;
  queryAnchors(input: ResourceAnchorQuery): Promise<ResourceAnchorQueryPage>;
  /** Query links for up to 100 resources in one indexed page. */
  queryAnchorsMany(
    input: Omit<ResourceAnchorQuery, "resource"> & { resources: ResourceRef[] },
  ): Promise<ResourceAnchorQueryPage>;
  /** @deprecated Use queryAnchors for a required nullable cursor. */
  listAnchors(input: ResourceAnchorQuery): Promise<ResourceAnchorPage>;
  /** Publish a committed removal to clients displaying this project resource. */
  removed(resource: ResourceRef): Promise<void>;
  /** Allocate an ID and shorthand. idPrefix selects the same compact ID format as storage.ids.create. */
  allocate(input: { kind: string; idPrefix?: string }): Promise<{ id: string; shorthand: string }>;
  /** Allocate 1–100 IDs and consecutive shorthands for one kind in one save, in order. Later allocations continue after them. */
  allocateMany(input: { kind: string; count: number; idPrefix?: string }): Promise<{ id: string; shorthand: string }[]>;
  /** Read the core-owned current number. Returns null for an unknown resource. */
  identity(input: { kind: string; id: string }): Promise<ResourceIdentity | null>;
  /** Read at most 100 current identities in input order. Unknown IDs return null. */
  identityMany(input: { kind: string; ids: string[] }): Promise<(ResourceIdentity | null)[]>;
  /** Current matches come first; shared aliases can return several resources. */
  findByShorthand(input: { kind: string; shorthand: string }): Promise<ResourceIdentity[]>;
}

export interface ViewHierarchyParent {
  type: "view";
  viewId: string;
}

export interface RendererInvocationContext {
  placement: "visible" | "background";
}

export interface RendererContext {
  pageParams?: import("./pages").PageParams;
  rendererId: string;
  projectId?: string;
  modeId?: string;
  resource?: ResourceRef;
  invocation?: RendererInvocationContext;
}

export interface ResourceAnchor extends ResourceRef {
  role?: ResourceRole;
}

export interface PackageAssetDescriptor {
  kind: "package-asset";
  path: string;
  baseUrl: string;
}
