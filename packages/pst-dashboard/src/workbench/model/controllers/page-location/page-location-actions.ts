import type { NavigationTargetPage, PageLocation, PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { isWorkbenchProjectUrl, normalizePageParams } from "pst-api-contracts";
import { batchWorkbenchChanges } from "../../shared/store/workbench-batch";
import type { WorkbenchStore } from "../../shared/store/workbench-store";
import type { createWorkbenchEvent } from "../../shared/workbench-event";
import { eligibleDefaultPage } from "./default-page";
import { inAppMode, isProjectMode, type ModeTrail } from "./page-location-modes";
import { pageLocationTarget } from "./page-location-target";
import type {
  CreateWorkbenchPageLocationControllerInput,
  ResolvedPageLocation,
  WorkbenchPageBrowserEntry,
  WorkbenchPageLocationController,
  WorkbenchPageLocationDiagnostic,
  WorkbenchPageLocationHistoryState,
  WorkbenchPageNavigationResult,
} from "./page-location-types";
import { isExplicitPageUrl, visitedProjectRoot } from "./page-url-resolver";

interface PageLocationControllerActionsInput<Value> {
  input: CreateWorkbenchPageLocationControllerInput<Value>;
  historyStore: WorkbenchStore<WorkbenchPageLocationHistoryState>;
  navigation: ReturnType<typeof createWorkbenchEvent<PageLocation>>;
  clearProject(projectId: string | undefined): void;
  resetHistory(): void;
  modeTrail: Pick<ModeTrail, "projectTarget" | "leave">;
  clearMissingPage(): boolean;
  restore(
    projectId: string,
    source: "boot" | "project-switch",
    useCurrentUrl: boolean,
    selectedModeId?: string,
  ): WorkbenchPageNavigationResult;
  resolveUrl(projectId: string, entry: WorkbenchPageBrowserEntry): ResolvedPageLocation | undefined;
  normalizeTarget(target: NavigationTargetPage): ResolvedPageLocation;
  normalizeStored(location: PageLocation): ResolvedPageLocation;
  locationsEqual(left: PageLocation | undefined, right: PageLocation | undefined): boolean;
  replay(projectId: string, resolved: ResolvedPageLocation): WorkbenchPageNavigationResult;
  select(projectId: string, resolved: ResolvedPageLocation): WorkbenchPageNavigationResult;
  replaceParams(projectId: string, resolved: ResolvedPageLocation): WorkbenchPageNavigationResult;
  commit(
    projectId: string,
    resolved: ResolvedPageLocation,
    history: "push" | "replace" | "none",
    action: string,
  ): WorkbenchPageNavigationResult;
  fail(source: WorkbenchPageLocationDiagnostic["source"], error: unknown): WorkbenchPageNavigationResult;
  closePlacement(identity: PlacementIdentity): WorkbenchPageNavigationResult;
  removeResource(resource: ResourceRef, retained: readonly PlacementIdentity[], placementsChanged?: boolean): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  dispose(): void;
}

const hasResolvableCurrentPageUrl = <Value>(actions: PageLocationControllerActionsInput<Value>, projectId: string) => {
  try {
    return Boolean(actions.resolveUrl(projectId, actions.input.browser.current()));
  } catch {
    return false;
  }
};

export const createPageLocationControllerActions = <Value>(
  actions: PageLocationControllerActionsInput<Value>,
): WorkbenchPageLocationController => {
  const { input } = actions;
  const { navigation } = actions;
  const commitExplicit = (
    projectId: string,
    resolved: ResolvedPageLocation,
    history: "push" | "replace" | "none",
    action: string,
  ) =>
    input.navigateTarget?.(pageLocationTarget(resolved.location), history) ??
    actions.commit(projectId, resolved, history, action);
  const navigated = (result: WorkbenchPageNavigationResult) => {
    if (result.ok) {
      input.activateLocation?.();
      navigation.notify(result.location);
    }
    return result;
  };
  // A target that cannot open leaves the empty project, never the current page's layout without a page.
  const openTarget = (resolve: () => ResolvedPageLocation, historyOverride?: "push") => {
    const { projectId, location } = input.registry.store.getState();
    if (!projectId) return actions.fail("navigation", new Error("Cannot navigate before a project is active"));
    let resolved: ResolvedPageLocation;
    try {
      resolved = resolve();
    } catch (error) {
      try {
        if (actions.clearMissingPage()) input.activateLocation?.();
      } catch (commitError) {
        return actions.fail("navigation", commitError);
      }
      return actions.fail("navigation", error);
    }
    try {
      const history = historyOverride ?? (actions.locationsEqual(location, resolved.location) ? "none" : "push");
      return navigated(commitExplicit(projectId, resolved, history, "openPageLocation"));
    } catch (error) {
      return actions.fail("navigation", error);
    }
  };
  return {
    historyStore: actions.historyStore,
    onDidNavigate: navigation.subscribe,
    removeResource: actions.removeResource,
    setProject(projectId) {
      if (input.registry.store.getState().projectId === projectId) return;
      actions.clearProject(projectId);
      actions.resetHistory();
    },
    clearProject() {
      actions.clearProject(undefined);
      actions.resetHistory();
    },
    isCurrentProjectUrl: (projectId) => isWorkbenchProjectUrl(input.browser.current().url, projectId),
    hasCurrentPageUrl: (projectId) => hasResolvableCurrentPageUrl(actions, projectId),
    getBootLocation(projectId, source) {
      try {
        const current = input.browser.current();
        if (isExplicitPageUrl(current.url, projectId)) {
          // Browser history can carry an old account's labels, metadata and parents.
          return actions.resolveUrl(projectId, source === "url-only" ? { url: current.url } : current)?.location;
        }
        if (source === "url-only") return undefined;
        const visitedRoot = visitedProjectRoot(current, projectId);
        const saved = visitedRoot ? { modeId: visitedRoot.modeId } : input.persistence.load(projectId);
        if (saved && "location" in saved && saved.location) return actions.normalizeStored(saved.location).location;
        if (saved?.modeId) return undefined;
        const page = eligibleDefaultPage(input);
        return page ? actions.normalizeTarget({ kind: "page", page: page.ref }).location : undefined;
      } catch {
        return undefined;
      }
    },
    boot: (projectId) => actions.restore(projectId, "boot", true),
    switchProject(projectId) {
      const modeId = input.registry.store.getState().activeModeId ?? input.modes.getActiveModeId?.();
      actions.clearProject(projectId);
      return actions.restore(projectId, "project-switch", false, modeId);
    },
    navigate(target, historyOverride) {
      const projectId = input.registry.store.getState().projectId;
      if (!projectId) return actions.fail("navigation", new Error("Cannot navigate before a project is active"));
      try {
        const resolved = actions.normalizeTarget(target);
        if (target.intent !== "restore" && input.navigateTarget)
          return navigated(input.navigateTarget(target, historyOverride));
        const current = input.registry.store.getState().location;
        if (current && target.intent !== "restore" && input.focusResource?.(resolved.location, resolved.open)) {
          navigation.notify(current);
          return { ok: true, location: current };
        }
        const history = actions.locationsEqual(input.registry.store.getState().location, resolved.location)
          ? "none"
          : "push";
        return navigated(actions.commit(projectId, resolved, historyOverride ?? history, "navigatePageLocation"));
      } catch (error) {
        return actions.fail("navigation", error);
      }
    },
    updateParams(patch) {
      const current = input.registry.store.getState();
      if (!current.location || !current.projectId) throw new Error("page_params_no_page");
      const page = input.registry.getPage(current.activePageId!);
      const values = { ...current.location.params };
      for (const [name, value] of Object.entries(patch)) {
        if (!page?.params || !Object.hasOwn(page.params, name)) throw new Error(`page_param_invalid: ${name}`);
        if (value === null) delete values[name];
        else values[name] = value;
      }
      const params = normalizePageParams(page?.params, values);
      const { params: previous, ...location } = current.location;
      const resolved = actions.normalizeStored({ ...location, ...(params ? { params } : {}) });
      if (actions.locationsEqual(current.location, resolved.location)) return current.location;
      const result = actions.replaceParams(current.projectId, resolved);
      if (!result.ok) throw new Error(result.diagnostic.message);
      return result.location;
    },
    selectTab(tab) {
      const { projectId, location: current } = input.registry.store.getState();
      if (!projectId || !current || current.tab === tab) return;
      const { tab: _previous, ...location } = current;
      const resolved = actions.normalizeStored({ ...location, ...(tab ? { tab } : {}) });
      const result = actions.replaceParams(projectId, resolved);
      if (!result.ok) throw new Error(result.diagnostic.message);
    },
    replay(location) {
      const projectId = input.registry.store.getState().projectId;
      if (!projectId) return actions.fail("history", new Error("Cannot replay a page before a project is active"));
      try {
        return actions.replay(projectId, actions.normalizeStored(location));
      } catch (error) {
        return actions.fail("history", error);
      }
    },
    select(location) {
      const projectId = input.registry.store.getState().projectId;
      if (!projectId)
        return actions.fail("navigation", new Error("Cannot select a Main view before a project is active"));
      try {
        return actions.select(projectId, actions.normalizeStored(location));
      } catch (error) {
        return actions.fail("navigation", error);
      }
    },
    navigateToParent() {
      const current = input.registry.store.getState();
      if (!current.projectId || !current.location?.parent) {
        return actions.fail("navigation", new Error("The active page does not have a parent location"));
      }
      try {
        return navigated(
          commitExplicit(
            current.projectId,
            actions.normalizeStored(current.location.parent),
            "replace",
            "navigateToParentPageLocation",
          ),
        );
      } catch (error) {
        return actions.fail("navigation", error);
      }
    },
    navigateToDefaultPage: () =>
      openTarget(() => {
        const page = eligibleDefaultPage(input);
        if (!page) throw new Error("The configured default page is unavailable");
        return actions.normalizeTarget({ kind: "page", page: page.ref });
      }, "push"),
    navigateToProject: () =>
      batchWorkbenchChanges(() => {
        if (!isProjectMode(input.registry.store.getState().activeModeId)) openTarget(actions.modeTrail.projectTarget);
        input.registry.setNavigationLocation(null);
      }),
    navigateToPreviousMode: () => actions.modeTrail.leave(openTarget),
    closePlacement: actions.closePlacement,
    goBack() {
      if (actions.canGoBack()) input.browser.back();
      else if (inAppMode(input.registry.store.getState())) actions.modeTrail.leave(openTarget);
    },
    goForward() {
      if (actions.canGoForward()) input.browser.forward();
    },
    dispose: actions.dispose,
  };
};
