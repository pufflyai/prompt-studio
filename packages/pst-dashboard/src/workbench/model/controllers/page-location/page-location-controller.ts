import type { NavigationTargetPage, PageLocation } from "@pstdio/sdk/extensions";
import { pageResourceStorageKey } from "pst-api-contracts";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { createWorkbenchEvent } from "../../shared/workbench-event";
import { eligibleDefaultPage } from "./default-page";
import { createPageHistoryReplay } from "./page-history-replay";
import { createPageLocationControllerActions } from "./page-location-actions";
import { createPageLocationBoot } from "./page-location-boot";
import {
  createPageHistoryEntry,
  createPageLocationFailureHandler,
  createPageLocationHistory,
  historyRemovalVersion,
  restoredModeVisits,
} from "./page-location-history-entry";
import { createModeTrail, inAppMode } from "./page-location-modes";
import {
  normalizeWorkbenchPageLocation,
  normalizeWorkbenchPageTarget,
  workbenchPageLocationsEqual,
} from "./page-location-normalization";
import { setPageLocationPreparation } from "./page-location-preparation";
import {
  createMainViewSelector,
  createPageLocationPreparer,
  createPageLocationPublisher,
  createPageLocationReplayer,
  createPageParamsUpdater,
  createPreparedPageLocationPublisher,
} from "./page-location-publish";
import { restoreRememberedLocation } from "./page-location-restoration";
import type {
  CreateWorkbenchPageLocationControllerInput,
  ResolvedPageLocation,
  WorkbenchPageHistoryState,
  WorkbenchPageLocationController,
} from "./page-location-types";
import { clearMissingPage, createUnavailablePagePublisher, replayUnavailablePage } from "./page-location-unavailable";
import { createPageNavigationMemory } from "./page-navigation-memory";
import { connectPageOwnerRemoval } from "./page-owner-removal";
import { createPagePlacementCloser } from "./page-placement-closer";
import { createPageResourceRemover } from "./page-resource-remover";
import { createPageUrlResolver } from "./page-url-resolver";

export type {
  CreateWorkbenchPageLocationControllerInput,
  PersistedWorkbenchPageLocation,
  WorkbenchPageBrowserEntry,
  WorkbenchPageHistoryState,
  WorkbenchPageLocationBrowser,
  WorkbenchPageLocationController,
  WorkbenchPageLocationDiagnostic,
  WorkbenchPageLocationHistoryState,
  WorkbenchPageLocationPersistence,
  WorkbenchPageNavigationResult,
} from "./page-location-types";

const normalizeTarget = <Value>(
  input: CreateWorkbenchPageLocationControllerInput<Value>,
  memory: ReturnType<typeof createPageNavigationMemory>,
  target: NavigationTargetPage,
): ResolvedPageLocation => {
  const pages = input.registry.listPages;
  const resources = getWorkbenchPageRegistryInternals(input.registry).resources;
  const resolved = normalizeWorkbenchPageTarget({
    target,
    pages: pages(),
    resources,
    active: input.registry.store.getState().location,
  });
  if (target.intent !== "restore") return resolved;
  return restoreRememberedLocation(
    resolved,
    memory.find(resolved.location),
    (location) => normalizeWorkbenchPageLocation({ location, pages: pages(), resources }),
    (location) => input.restoreLocation?.(location, input.registry.store.getState().projectId!) ?? location,
  );
};

const defaultPageLocation = <Value>(input: CreateWorkbenchPageLocationControllerInput<Value>) => {
  const page = eligibleDefaultPage(input);
  if (!page) throw new Error("The configured default page is unavailable");
  return normalizeWorkbenchPageTarget({
    target: { kind: "page", page: page.ref },
    pages: input.registry.listPages(),
    resources: getWorkbenchPageRegistryInternals(input.registry).resources,
  });
};

export const createWorkbenchPageLocationController = <Value>(
  input: CreateWorkbenchPageLocationControllerInput<Value>,
): WorkbenchPageLocationController => {
  const navigation = createWorkbenchEvent<PageLocation>("page navigation subscriber");
  const internals = getWorkbenchPageRegistryInternals(input.registry);
  const pages = input.registry.listPages;
  const resources = internals.resources;
  const memory = createPageNavigationMemory({ pages, resources });
  const history = createPageLocationHistory(() => inAppMode(input.registry.store.getState()));

  const fail = createPageLocationFailureHandler(input.reportDiagnostic);
  const historyEntry = createPageHistoryEntry({
    pages,
    resources,
    removalVersion: input.getResourceRemovalVersion,
    removalEpoch: input.getResourceRemovalEpoch,
  });

  const modeTrail = createModeTrail({
    pages,
    resolve: (location) => normalizeStored(location),
    resourceKey: (resource) => pageResourceStorageKey(resources.normalize(resource), resources),
    start: () => start(),
    index: history.getIndex,
    go: (delta) => input.browser.go(delta),
  });

  const publish = createPageLocationPublisher(input, internals, {
    getIndex: history.getIndex,
    commitIndex: history.commitIndex,
    entry: historyEntry,
    publish: history.publish,
    modeTrail,
    rememberLocation: memory.remember,
  });
  const publishUnavailable = createUnavailablePagePublisher(input, history, historyEntry, modeTrail.clear);
  const prepareState = createPageLocationPreparer(input.registry);
  const commit = (
    projectId: string,
    resolved: ResolvedPageLocation,
    history: "push" | "replace" | "none",
    action: string,
  ) =>
    publish(projectId, prepareState.open(projectId, resolved, action), history, action, () =>
      memory.consume(resolved.consumeRemembered),
    );

  const normalizeStored = (location: PageLocation): ResolvedPageLocation =>
    normalizeWorkbenchPageLocation({ location, pages: pages(), resources });
  const restoreResolved = (resolved: ResolvedPageLocation, projectId: string, removalVersion?: number) =>
    restoreRememberedLocation(
      resolved,
      resolved.location,
      normalizeStored,
      (location) => input.restoreLocation?.(location, projectId, removalVersion) ?? location,
    );

  const start = () => defaultPageLocation(input);

  const missingPage = (projectId: string | undefined, operation: "push" | "replace" | "none", modeId?: string) =>
    clearMissingPage(input, history, historyEntry, modeTrail.clear, projectId, operation, modeId);

  const resolveUrl = createPageUrlResolver({
    pages,
    resources,
    normalize: normalizeStored,
    root: start,
  });

  const removalVersion = historyRemovalVersion(input);
  const adoptEntry = (state: WorkbenchPageHistoryState) => {
    history.adopt(state.index);
    modeTrail.adopt(restoredModeVisits(input, state));
  };

  const restore = createPageLocationBoot({
    controller: input,
    resetHistory: history.reset,
    adoptEntry,
    modeTrail,
    loadMemory: memory.load,
    consumeMemory: memory.consume,
    resolveUrl,
    normalizeStored,
    restoreResolved,
    start,
    prepare: prepareState,
    publish,
    publishUnavailable,
    missingPage,
    commit,
    notify: navigation.notify,
    fail,
  });

  const onPopState = createPageHistoryReplay({
    projectId: () => input.registry.store.getState().projectId,
    removalVersion,
    adopt: adoptEntry,
    resolve: resolveUrl,
    restore: input.navigateHistory
      ? (resolved, _projectId, removalVersion) =>
          normalizeStored(input.restoreHistoryLocation?.(resolved.location, removalVersion) ?? resolved.location)
      : restoreResolved,
    locationsEqual: (left, right) => workbenchPageLocationsEqual(left, right, resources, pages()),
    commit: (projectId, resolved, operation, action) =>
      input.navigateHistory?.(resolved.location, operation) ?? commit(projectId, resolved, operation, action),
    notify: navigation.notify,
    fail: (error) => missingPage(input.registry.store.getState().projectId, "none") || fail("history", error),
  });
  const popStateSubscription = input.browser.onPopState((entry) => {
    if (!replayUnavailablePage(input, adoptEntry, publishUnavailable)) onPopState(entry);
  });
  const pageRemovalSubscription = connectPageOwnerRemoval({
    registry: input.registry,
    pages,
    resources,
    normalizeStored,
    start,
    commit,
    fail,
  });

  const closeActivePlacement = createPagePlacementCloser({
    commit,
    fail,
    getCurrent: () => input.registry.store.getState(),
    getPageRef: (pageId) => input.registry.getPage(pageId)?.ref,
    normalizeStored,
    resolveClosePlacement: internals.resolveClosePlacement,
  });

  const controller = createPageLocationControllerActions({
    input,
    historyStore: history.store,
    navigation,
    clearProject(projectId) {
      // The remembered ways out belong to the project the user is leaving.
      modeTrail.clear();
      memory.load(projectId, projectId ? input.persistence.load(projectId)?.remembered : undefined);
      internals.clearProject(projectId);
    },
    resetHistory: history.reset,
    modeTrail,
    clearMissingPage: () => missingPage(input.registry.store.getState().projectId!, "push"),
    restore,
    resolveUrl,
    normalizeTarget: (target) => normalizeTarget(input, memory, target),
    normalizeStored,
    locationsEqual: (left, right) => workbenchPageLocationsEqual(left, right, resources, pages()),
    commit,
    replay: (projectId, resolved) =>
      createPageLocationReplayer({
        registry: input.registry,
        prepare: prepareState.open,
        publish,
        consumeRemembered: memory.consume,
      })(projectId, restoreResolved(resolved, projectId)),
    replaceParams: createPageParamsUpdater({ registry: input.registry, prepare: prepareState.open, publish }),
    select: createMainViewSelector({ prepare: prepareState.select, publish }),
    fail,
    closePlacement: closeActivePlacement,
    removeResource: createPageResourceRemover({
      getState: input.registry.store.getState,
      resources,
      forgetModeTrail: modeTrail.forget,
      forgetMemory: memory.forgetResource,
      persistence: input.persistence,
      start,
      commit,
    }),
    canGoBack: history.canGoBack,
    canGoForward: history.canGoForward,
    dispose() {
      popStateSubscription.dispose();
      pageRemovalSubscription();
    },
  });
  setPageLocationPreparation<Value>(controller, {
    resolve: (target) => normalizeTarget(input, memory, target),
    defaultTarget: start,
    commitUnavailable: publishUnavailable,
    commit: createPreparedPageLocationPublisher(input, publish, memory.consume),
  });
  return controller;
};
