import type { PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchPageRegistry, WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import {
  getWorkbenchPageRegistryInternals,
  type WorkbenchPageRegistryInternals,
} from "../../registries/pages/page-registry-internals";
import { batchWorkbenchChanges } from "../../shared/store/workbench-batch";
import { runWorkbenchEffect } from "../../shared/workbench-effect";
import type { createPageHistoryEntry } from "./page-location-history-entry";
import type { ModeTrail } from "./page-location-modes";
import { workbenchPageLocationsEqual } from "./page-location-normalization";
import { refreshOpenPageInstances } from "./page-location-refresh";
import type {
  CreateWorkbenchPageLocationControllerInput,
  RememberedWorkbenchPageLocation,
  ResolvedPageLocation,
} from "./page-location-types";

export const createPageLocationPublisher = <Value>(
  input: CreateWorkbenchPageLocationControllerInput<Value>,
  internals: WorkbenchPageRegistryInternals<Value>,
  hooks: {
    getIndex(): number;
    commitIndex(index: number, push: boolean): void;
    entry: ReturnType<typeof createPageHistoryEntry>;
    publish(): void;
    modeTrail: Pick<ModeTrail, "next" | "remember">;
    rememberLocation(location: PageLocation): readonly RememberedWorkbenchPageLocation[];
  },
) => {
  return (
    projectId: string,
    state: WorkbenchPageRegistryStoreState<Value>,
    history: "push" | "replace" | "none",
    action: string,
    beforePublish?: () => void,
    operation: "navigate" | "select" = "navigate",
  ) =>
    batchWorkbenchChanges(() => {
      const location = state.location;
      if (!location) throw new Error("Prepared page navigation has no location");
      const previous = input.registry.store.getState();
      const modeVisits = hooks.modeTrail.next(previous, state.activeModeId, history);
      const nextIndex = history === "push" ? hooks.getIndex() + 1 : hooks.getIndex();
      // Browser history is the commit boundary. Serialization and the browser write
      // can fail, so both precede changes to stores, placement owners, and caches.
      if (history !== "none") input.browser[history](hooks.entry(projectId, location, nextIndex, { modeVisits }));
      hooks.commitIndex(nextIndex, history === "push");
      beforePublish?.();
      const passive =
        action === "updatePageParams" ||
        // Panel opens retain the Main location object. Explicit page opens resolve a new one, even for the same URL.
        (action === "navigateCompoundTarget" && previous.location === location) ||
        (action === "replayWorkbenchPageHistory" &&
          previous.projectId === projectId &&
          workbenchPageLocationsEqual(previous.location, location, internals.resources, input.registry.listPages()));
      internals.publish(
        { ...state, navigationLocation: passive ? previous.navigationLocation : undefined },
        action,
        operation,
      );
      const rootLevel = hooks.modeTrail.remember(location, modeVisits);
      const remembered = hooks.rememberLocation(location);
      runWorkbenchEffect(`page location cache for ${projectId}`, () =>
        input.persistence.save(projectId, { location, remembered, ...(rootLevel ? { rootLevel } : {}) }),
      );
      hooks.publish();
      return { ok: true, location } as const;
    });
};

export const createPageLocationReplayer =
  <Value>(input: {
    registry: WorkbenchPageRegistry<Value>;
    prepare(projectId: string, resolved: ResolvedPageLocation, action: string): WorkbenchPageRegistryStoreState<Value>;
    publish: ReturnType<typeof createPageLocationPublisher<Value>>;
    consumeRemembered?(location: PageLocation | undefined): void;
  }) =>
  (projectId: string, resolved: ResolvedPageLocation) => {
    const action = "replayWorkbenchPageHistory";
    const current = input.registry.store.getState();
    const state = input.prepare(projectId, resolved, action);
    const { resources } = getWorkbenchPageRegistryInternals(input.registry);
    // Hydrating the current location updates its views without reselecting Main.
    const refresh =
      current.projectId === projectId &&
      workbenchPageLocationsEqual(current.location, resolved.location, resources, input.registry.listPages());
    const next = refresh
      ? getWorkbenchPageRegistryInternals(input.registry).prepare.compose(current, {
          ...current,
          location: state.location,
          pageStates: refreshOpenPageInstances(current.pageStates, state.pageStates),
          activate: [],
          action,
        })
      : state;
    return input.publish(projectId, next, "replace", action, () =>
      input.consumeRemembered?.(resolved.consumeRemembered),
    );
  };

// Page parameter edits refresh the existing viewers without selecting the landing panel again.
export const createPageParamsUpdater =
  <Value>(input: {
    registry: WorkbenchPageRegistry<Value>;
    prepare(projectId: string, resolved: ResolvedPageLocation, action: string): WorkbenchPageRegistryStoreState<Value>;
    publish: ReturnType<typeof createPageLocationPublisher<Value>>;
  }) =>
  (projectId: string, resolved: ResolvedPageLocation) => {
    const action = "updatePageParams";
    const current = input.registry.store.getState();
    const state = input.prepare(projectId, resolved, action);
    const next = getWorkbenchPageRegistryInternals(input.registry).prepare.compose(current, {
      ...current,
      location: state.location,
      pageStates: refreshOpenPageInstances(current.pageStates, state.pageStates),
      activate: [],
      action,
    });
    return input.publish(projectId, next, "replace", action);
  };

export const createPageLocationPreparer = <Value>(registry: WorkbenchPageRegistry<Value>) => {
  const internals = getWorkbenchPageRegistryInternals(registry);
  const target = (projectId: string, resolved: ResolvedPageLocation, action: string) => ({
    pageId: resolved.pageId,
    projectId,
    location: resolved.location,
    action,
    open: resolved.open,
    resource: resolved.location.resource,
    section: resolved.location.section,
    position: resolved.location.position,
    pageStates: resolved.pageStates,
  });
  return {
    select: (projectId: string, resolved: ResolvedPageLocation, action: string) =>
      internals.prepare.selection(target(projectId, resolved, action), registry.store.getState()),
    open: (projectId: string, resolved: ResolvedPageLocation, action: string) =>
      internals.prepare.location(target(projectId, resolved, action), registry.store.getState()),
    restore: (projectId: string, resolved: ResolvedPageLocation, action: string) =>
      internals.prepare.restore(target(projectId, resolved, action), registry.store.getState()),
  };
};

export const createMainViewSelector =
  <Value>(input: {
    prepare: ReturnType<typeof createPageLocationPreparer<Value>>["select"];
    publish: ReturnType<typeof createPageLocationPublisher<Value>>;
  }) =>
  (projectId: string, resolved: ResolvedPageLocation) =>
    input.publish(
      projectId,
      input.prepare(projectId, resolved, "selectMainView"),
      "replace",
      "selectMainView",
      undefined,
      "select",
    );

export const createPreparedPageLocationPublisher =
  <Value>(
    input: CreateWorkbenchPageLocationControllerInput<Value>,
    publish: ReturnType<typeof createPageLocationPublisher<Value>>,
    consume: (location: PageLocation | undefined) => void,
  ) =>
  (
    state: WorkbenchPageRegistryStoreState<Value>,
    beforePublish?: () => void,
    consumeRemembered: readonly PageLocation[] = [],
    historyOverride?: "push" | "replace" | "none",
  ) => {
    if (!state.projectId || !state.location) throw new Error("Cannot navigate before a project is active");
    const { resources } = getWorkbenchPageRegistryInternals(input.registry);
    const history = workbenchPageLocationsEqual(
      input.registry.store.getState().location,
      state.location,
      resources,
      input.registry.listPages(),
    )
      ? "none"
      : "push";
    return publish(state.projectId, state, historyOverride ?? history, "navigateCompoundTarget", () => {
      beforePublish?.();
      for (const location of consumeRemembered) consume(location);
    });
  };
