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
  onPopState(listener: (entry: WorkbenchPageBrowserEntry) => void): { dispose(): void };
}

export interface PersistedWorkbenchPageLocation {
  location?: PageLocation;
  // A locationless Main retains its mode while content lives in auxiliary panels.
  modeId?: string;
  // The last location outside every Sidenav level. Users return here when a level hides the project rows.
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

export interface WorkbenchPageHistoryState {
  kind: "pstdio.page-location";
  index: number;
  projectId: string;
  routeKey?: string;
  location?: PageLocation;
  modeId?: string;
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
  replay(location: PageLocation): WorkbenchPageNavigationResult;
  /** Update Main's route after selecting a view already in its current tray. */
  select(location: PageLocation): WorkbenchPageNavigationResult;
  navigateToParent(): WorkbenchPageNavigationResult;
  /** Opens the last location outside every Sidenav level, or the configured default when there is none. */
  navigateToRootLevel(): WorkbenchPageNavigationResult;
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
