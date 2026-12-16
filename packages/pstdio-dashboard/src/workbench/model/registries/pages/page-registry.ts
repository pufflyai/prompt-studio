import { pageResourceStorageKey, validatePageParamDefinitions } from "pstdio-api-contracts";
import { canonicalRegistryId } from "../../shared/contributions/identity-aliases";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import { contextualResourceRef } from "../../shared/contributions/resource-identity";
import { createDisposable } from "../../shared/disposable";
import { batchWorkbenchChanges } from "../../shared/store/workbench-batch";
import { composeOwnedPlacements, reconcileOwnedPlacements } from "../layout/placement-reconciliation";
import { resolvePageContent } from "./page-content";
import { resolvePagePlacementClose } from "./page-placement-close";
import { pinPagePlacement } from "./page-placement-pin";
import { refreshPagePlacementReference } from "./page-placement-reference";
import { createPagePreparation } from "./page-preparation";
import { registerWorkbenchPage } from "./page-registration";
import { setWorkbenchPageRegistryInternals, type WorkbenchPageLocationCommitInput } from "./page-registry-internals";
import {
  createPageRegistryStore,
  type PageRegistryCommitInput,
  refreshActiveModePlacements,
  refreshShellPlacements,
} from "./page-registry-state";
import type {
  CreateWorkbenchPageRegistryInput,
  WorkbenchPageRegistry,
  WorkbenchPageRegistryStoreState,
  WorkbenchPageResourceCodec,
} from "./page-registry-types";
import { refreshPageResources, refreshResourceLocation } from "./page-resource-refresh";
import { pageStateKey, pageStateOwnerKey } from "./page-state-key";

export type {
  CreateWorkbenchPageRegistryInput,
  WorkbenchPageContribution,
  WorkbenchPageMain,
  WorkbenchPageOpenInput,
  WorkbenchPagePlacementInput,
  WorkbenchPageRegistry,
  WorkbenchPageRegistryStoreState,
  WorkbenchPageResourceCodec,
  WorkbenchPageRuntimeState,
  WorkbenchPageSlot,
  WorkbenchPageSlotInstance,
  WorkbenchPageSlotOpenInput,
} from "./page-registry-types";

export const createWorkbenchPageRegistry = <Value>(
  input: CreateWorkbenchPageRegistryInput<Value>,
): WorkbenchPageRegistry<Value> => {
  const normalizeResource = (resource: Parameters<WorkbenchPageResourceCodec["normalize"]>[0]) =>
    input.resources.normalize(resource);
  const resourceKey = (resource: Parameters<WorkbenchPageResourceCodec["toUri"]>[0]) =>
    pageResourceStorageKey(normalizeResource(resource), input.resources);
  const store = createPageRegistryStore(input);
  let pageListing:
    | {
        source: WorkbenchPageRegistryStoreState<Value>["pages"];
        sorted: ReturnType<WorkbenchPageRegistry<Value>["listPages"]>;
      }
    | undefined;
  let runtime:
    | ((
        state: WorkbenchPageRegistryStoreState<Value>,
        operation: "navigate" | "select",
      ) => WorkbenchPageRegistryStoreState<Value>["layoutActivation"])
    | undefined;
  let normalizeState:
    | ((
        state: WorkbenchPageRegistryStoreState<Value>,
        operation: "navigate" | "select",
      ) => WorkbenchPageRegistryStoreState<Value>)
    | undefined;
  let publishingState: WorkbenchPageRegistryStoreState<Value> | undefined;

  const publishState = (
    state: WorkbenchPageRegistryStoreState<Value>,
    action: string,
    operation: "navigate" | "select" = "navigate",
  ) =>
    batchWorkbenchChanges(() => {
      const previous = store.getState();
      const page = state.pages[state.activePageId ?? ""];
      if (
        state.navigationLocation !== undefined &&
        (previous.projectId !== state.projectId ||
          previous.activeModeId !== state.activeModeId ||
          previous.activePageId !== state.activePageId ||
          (page &&
            pageStateOwnerKey(page, previous.location?.resource, input.resources) !==
              pageStateOwnerKey(page, state.location?.resource, input.resources)))
      )
        state = { ...state, navigationLocation: undefined };
      state = normalizeState?.(state, operation) ?? state;
      const storeBeforeRuntime = store.getState();
      const previousPublishingState = publishingState;
      publishingState = state;
      try {
        const layoutActivation = runtime?.(state, operation);
        state = { ...state, layoutActivation: layoutActivation || undefined };
      } finally {
        publishingState = previousPublishingState;
      }
      // A layout listener may synchronously commit a panel opened for the new page.
      // That nested commit already includes this state and must not be overwritten.
      if (store.getState() === storeBeforeRuntime) store.setState(state, false, action);
    });

  const requirePage = (pageId: string) => {
    const page = store.getState().pages[canonicalRegistryId(store, pageId)];
    if (!page) throw new Error(`Unknown page: ${pageId}`);
    return page;
  };

  const prepare = createPagePreparation(input);
  const commit = (next: PageRegistryCommitInput<Value>) =>
    publishState(prepare.compose(publishingState ?? store.getState(), next), next.action);
  const activatePageWithStates = (target: WorkbenchPageLocationCommitInput) =>
    publishState(prepare.location(target, store.getState()), target.action);

  const registry: WorkbenchPageRegistry<Value> = {
    store,
    getContent() {
      return resolvePageContent(store.getState());
    },
    setNavigationLocation(navigationLocation) {
      store.setState({ navigationLocation }, false, "setNavigationLocation");
    },

    registerPage(page) {
      validatePageParamDefinitions(page.params);
      return registerWorkbenchPage({
        page,
        registryInput: input,
        store,
        publishState,
        normalizeResource,
        resourceKey,
      });
    },

    getPage(pageId) {
      return store.getState().pages[canonicalRegistryId(store, pageId)];
    },

    listPages() {
      const pages = store.getState().pages;
      // Location and layout updates read the same immutable page dictionary many times.
      if (pageListing?.source !== pages)
        pageListing = {
          source: pages,
          sorted: Object.values(pages).sort((left, right) => left.id.localeCompare(right.id)),
        };
      // Callers own their list; sorting or removing an entry must not alter later reads.
      return pageListing.sorted.slice();
    },

    resourceReferenceKey(resource, context) {
      const state = store.getState();
      const pages = Object.values(state.pages);
      const normalized = contextualResourceRef(
        normalizeResource(resource),
        state.projectId,
        context?.kinds ?? pages.flatMap((page) => page.resource?.kinds ?? []),
      );
      const keys = new Set(
        pages.flatMap((page) =>
          page.document && page.resource && resourceMatchesConstraint(page.resource, normalized)
            ? [page.document.metadataKey]
            : [],
        ),
      );
      return JSON.stringify([
        resourceKey(normalized),
        [...keys].sort().map((key) => [key, normalized.metadata?.[key] ?? null]),
      ]);
    },

    refreshResource(resource) {
      const state = store.getState();
      const pages = Object.values(state.pages);
      commit({
        ...state,
        location: refreshResourceLocation(state.location, resource, registry.resourceReferenceKey, pages),
        pageStates: refreshPageResources(state.pageStates, resource, registry.resourceReferenceKey, pages),
        action: "refreshPageResource",
      });
    },

    refreshPlacement(identity, reference) {
      publishState(refreshPagePlacementReference(store.getState(), identity, reference, input), "refreshPagePlacement");
    },

    pinPlacement(identity, open) {
      commit({ ...pinPagePlacement(store.getState(), identity, input.resources, open), action: "pinPagePlacement" });
    },

    openSlot(target) {
      publishState(prepare.slot(target, store.getState()), "openPageSlot");
    },
  };

  setWorkbenchPageRegistryInternals(registry, {
    resources: input.resources,
    prepare,
    publish: publishState,
    onDidCommit: (listener) => createDisposable(store.api.subscribe(listener)),
    getPublishingState: () => publishingState ?? store.getState(),
    connectRuntime(apply, normalize) {
      if (runtime) throw new Error("Workbench page registry already has a runtime");
      runtime = apply;
      normalizeState = normalize;
      try {
        publishState(store.getState(), "connectPageRuntime");
      } catch (error) {
        runtime = undefined;
        normalizeState = undefined;
        throw error;
      }
      return createDisposable(() => {
        if (runtime === apply) {
          runtime = undefined;
          normalizeState = undefined;
        }
      });
    },
    refreshModePlacements(destination) {
      refreshActiveModePlacements({
        state: publishingState ?? store.getState(),
        registryInput: input,
        commit,
        destination,
      });
    },
    refreshShellPlacements(destination) {
      refreshShellPlacements({ state: publishingState ?? store.getState(), commit, destination });
    },
    activateLocation: activatePageWithStates,
    clearProject(projectId) {
      const current = store.getState();
      const placements = composeOwnedPlacements({ shell: input.resolveShellPlacements() }).placements;
      const pageStates = {};
      publishState(
        {
          ...current,
          pageStates,
          projectId,
          location: undefined,
          navigationLocation: undefined,
          activePageId: undefined,
          activeModeId: undefined,
          placements,
          reconciliation: reconcileOwnedPlacements({
            current: current.placements,
            desired: placements,
            valuesEqual: input.valuesEqual,
          }),
        },
        "clearPageProject",
      );
    },
    resolveClosePlacement(identity) {
      const current = store.getState();
      if (identity.kind !== "page") throw new Error("Page registry can close only page-owned placements");
      return resolvePagePlacementClose({
        identity,
        page: requirePage(identity.pageId),
        state: current,
        stateKey: pageStateKey(requirePage(identity.pageId), current.location, input.resources),
        resourceKey,
      });
    },
  });

  return registry;
};
