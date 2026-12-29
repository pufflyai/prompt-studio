import type {
  FileRendererSectionTarget,
  FileSourcePosition,
  Localizable,
  PageDocumentDeclaration,
  PageLocation,
  PageParamDefinition,
  PageRef,
  PlacementRef,
  ResourceConstraint,
  ResourceRef,
  ViewLocation,
  ViewRef,
} from "@pstdio/sdk/extensions";
import type { WorkbenchStore } from "../../shared/store/workbench-store";
import type { WorkbenchTabSnapshot } from "../layout/layout-types";
import type { PlacementIdentity } from "../layout/placement-identity";
import type { OwnedPlacementReconciliation, ResolvedOwnedPlacement } from "../layout/placement-reconciliation";
import type { WorkbenchPlacementPresentation } from "../views/view-placement";

export type WorkbenchPagePlaceholder =
  | ViewRef
  | { readonly view: ViewRef; readonly breadcrumb?: Pick<WorkbenchTabSnapshot, "label" | "icon" | "menu"> };

export interface WorkbenchPageContribution {
  id: string;
  ref: PageRef;
  title?: Localizable<string>;
  icon?: string;
  path: string;
  modeId: string;
  parentId?: string;
  resource?: ResourceConstraint;
  document?: PageDocumentDeclaration;
  params?: Readonly<Record<string, PageParamDefinition>>;
  /** The page's content. Main stays empty on a page without one. */
  view?: ViewRef;
  /** Makes the page a group of the pages below it: opening it opens this one. */
  defaultPage?: PageRef;
  /** A live name and icon, such as the title of the open session. */
  tab?: WorkbenchPlacementPresentation["tab"];
  /** Shown while a resource page has no resource. */
  empty?: WorkbenchPagePlaceholder;
  /** Keep the view open and pass it the next resource, instead of loading it again for each one. */
  reuseViewForResources?: boolean;
  /** The panel that shows the same content beside other pages. */
  panelView?: PlacementRef;
}

export interface WorkbenchPageResourceCodec {
  normalize(resource: ResourceRef): ResourceRef;
  toUri(resource: ResourceRef): string;
  fromUri(uri: string): ResourceRef | undefined;
}

/** What a page last showed for one resource or document. */
export interface WorkbenchPageContentState extends ViewLocation {
  instanceKey: string;
  resource?: ResourceRef;
}

export interface WorkbenchPagePlacementInput extends WorkbenchPageContentState {
  identity: PlacementIdentity;
  page: WorkbenchPageContribution;
  viewId: string;
  pageOwnerLocation?: PageLocation;
}

export interface WorkbenchPageOpenInput {
  pageId: string;
  resource?: ResourceRef;
  section?: FileRendererSectionTarget;
  position?: FileSourcePosition;
}

export interface WorkbenchPageRegistryStoreState<Value> {
  /** The runtime's committed result; consumers must not infer mode restoration from page caches. */
  layoutActivation?: "open-page" | "restore-mode";
  pages: Readonly<Record<string, WorkbenchPageContribution>>;
  pageStates: Readonly<Record<string, WorkbenchPageContentState>>;
  projectId?: string;
  location?: PageLocation;
  /** Sidenav scope: undefined follows Main; null shows the mode's root navigation. */
  navigationLocation?: PageLocation | null;
  activeModeId?: string;
  activePageId?: string;
  placements: readonly ResolvedOwnedPlacement<Value>[];
  reconciliation: OwnedPlacementReconciliation<Value>;
}

export interface CreateWorkbenchPageRegistryInput<Value> {
  validateMode?(modeId: string): void;
  resolveShellPlacements(context?: {
    modeId: string;
    pageId?: string;
    projectId?: string;
    location?: PageLocation;
  }): readonly ResolvedOwnedPlacement<Value>[];
  resolveModePlacements(
    modeId: string,
    location?: PageLocation,
    projectId?: string,
    pageId?: string,
  ): readonly ResolvedOwnedPlacement<Value>[];
  resolvePagePlacement(input: WorkbenchPagePlacementInput): Value;
  resources: WorkbenchPageResourceCodec;
  valuesEqual(current: Value, desired: Value): boolean;
  registerPagePlacements?(page: WorkbenchPageContribution): { dispose(): void };
}

export interface WorkbenchPageRegistry<Value> {
  store: WorkbenchStore<WorkbenchPageRegistryStoreState<Value>>;
  /** Current page-owned Main content, outside the tab layout. */
  getContent(): Value | undefined;
  setNavigationLocation(location: PageLocation | null): void;
  registerPage(page: WorkbenchPageContribution): { dispose(): void };
  getPage(pageId: string): WorkbenchPageContribution | undefined;
  listPages(): WorkbenchPageContribution[];
  resourceReferenceKey(resource: ResourceRef, context?: ResourceConstraint): string;
  refreshResource(resource: ResourceRef): void;
}
