import type {
  NavigationTargetPage,
  PageLocation,
  PageParamValue,
  PageRef,
  PlacementIdentity,
  ResourceRef,
} from "@pstdio/sdk/extensions";
import type { NavigationTreeRegistry } from "../../registries/navigation/navigation-tree-registry";
import type { WorkbenchPageRegistry, WorkbenchPageRuntimeState } from "../../registries/pages/page-registry";
import type { WorkbenchStore } from "../../shared/store/workbench-store";
import type { NavigationLevelModes } from "./navigation-level";

export interface WorkbenchPageBrowserEntry {
  url: string;
  state?: unknown;
}

export interface WorkbenchPageLocationBrowser {
  current(): WorkbenchPageBrowserEntry;
  push(entry: WorkbenchPageBrowserEntry): void;
  replace(entry: WorkbenchPageBrowserEntry): void;
  back(): void;
  forward(): void;
  /** Moves by several entries at once. False when the browser cannot reach that entry. */
  go(delta: number): boolean;
  onPopState(listener: (entry: WorkbenchPageBrowserEntry) => void): { dispose(): void };
}

export interface PersistedWorkbenchPageLocation {
  location?: PageLocation;
  // A locationless Main retains its mode while content lives in auxiliary panels.
  modeId?: string;
  // The last location in the project mode. Users return here when an app replaces the project Sidenav.
  rootLevel?: PageLocation;
  remembered?: readonly RememberedWorkbenchPageLocation[];
}
export interface RememberedWorkbenchPageLocation {
  page: PageRef;
  resource?: ResourceRef;
  parent?: PageLocation;
  modeId: string;
  location: PageLocation;
}

export interface WorkbenchPageLocationPersistence {
  load(projectId: string): PersistedWorkbenchPageLocation | undefined;
  save(projectId: string, persisted: PersistedWorkbenchPageLocation): void;
}

export interface WorkbenchPageLocationDiagnostic {
  code: "page-location-unresolved";
  source: "boot" | "history" | "navigation" | "project-switch";
  message: string;
}

/** A history entry in another mode that the user came through. The project root has no location. */
export interface ModeVisit {
  index: number;
  location?: PageLocation;
}

export interface WorkbenchPageHistoryState {
  kind: "pstdio.page-location";
  index: number;
  projectId: string;
  routeKey?: string;
  location?: PageLocation;
  modeId?: string;
  /** The way out of the entry's app, oldest first. */
  modeVisits?: readonly ModeVisit[];
  /** A saved page could not load here, so a later visit still tries it. */
  unrestored?: true;
  removalVersion?: number;
  removalEpoch?: string;
}

export type WorkbenchPageNavigationResult =
  | { ok: true; location: PageLocation }
  | { ok: false; diagnostic: WorkbenchPageLocationDiagnostic };

export interface CreateWorkbenchPageLocationControllerInput<Value> {
  registry: WorkbenchPageRegistry<Value>;
  browser: WorkbenchPageLocationBrowser;
  navigationTrees: NavigationTreeRegistry;
  modes: NavigationLevelModes & { getActiveModeId?(): string | undefined };
  persistence: WorkbenchPageLocationPersistence;
  defaultPage?: PageRef | (() => PageRef | undefined);
  getResourceRemovalVersion?(): number;
  getResourceRemovalEpoch?(): string;
  restoreLocation?(location: PageLocation, projectId: string, removalVersion?: number): PageLocation;
  focusResource?(location: PageLocation, open?: import("@pstdio/sdk/extensions").PageOpenIntent): boolean;
  navigateTarget?(target: NavigationTargetPage, history?: "push" | "replace" | "none"): WorkbenchPageNavigationResult;
  navigateHistory?(location: PageLocation, history: "replace" | "none"): WorkbenchPageNavigationResult;
  restoreHistoryLocation?(location: PageLocation, removalVersion: number): PageLocation;
  activateLocation?(): void;
  reportDiagnostic?(diagnostic: WorkbenchPageLocationDiagnostic): void;
}

export interface WorkbenchPageLocationController {
  historyStore: WorkbenchStore<WorkbenchPageLocationHistoryState>;
  setProject(projectId: string): void;
  clearProject(): void;
  isCurrentProjectUrl(projectId: string): boolean;
  hasCurrentPageUrl(projectId: string): boolean;
  /** Resolves the URL, saved location, or configured default without changing navigation. */
  getBootLocation(projectId: string, source?: "url-only"): PageLocation | undefined;
  boot(projectId: string): WorkbenchPageNavigationResult;
  switchProject(projectId: string): WorkbenchPageNavigationResult;
  onDidNavigate(listener: (location: PageLocation) => void): { dispose(): void };
  navigate(target: NavigationTargetPage, history?: "push" | "replace" | "none"): WorkbenchPageNavigationResult;
  updateParams(patch: Readonly<Record<string, PageParamValue | null>>): PageLocation;
  /** Select a section of the active page. Omit the section for the page's default one. */
  selectTab(tab: string | undefined): void;
  replay(location: PageLocation): WorkbenchPageNavigationResult;
  /** Update Main's route after selecting a view already in its current tray. */
  select(location: PageLocation): WorkbenchPageNavigationResult;
  navigateToParent(): WorkbenchPageNavigationResult;
  /** Shows the project's navigation root. From an app mode, first returns to the last project page. */
  navigateToProject(): void;
  /** Returns to where the user was before the active mode, or to the project when that is unknown. */
  navigateToPreviousMode(): void;
  navigateToDefaultPage(): WorkbenchPageNavigationResult;
  closePlacement(identity: PlacementIdentity): WorkbenchPageNavigationResult;
  removeResource(resource: ResourceRef, retained: readonly PlacementIdentity[], placementsChanged?: boolean): void;
  goBack(): void;
  goForward(): void;
  dispose(): void;
}

export interface WorkbenchPageLocationHistoryState {
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface ResolvedPageLocation {
  pageId: string;
  location: PageLocation;
  open?: NavigationTargetPage["open"];
  pageStates?: Readonly<Record<string, WorkbenchPageRuntimeState>>;
  consumeRemembered?: PageLocation;
}
