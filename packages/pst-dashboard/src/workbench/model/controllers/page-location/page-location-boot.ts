import type { PageLocation } from "@pstdio/sdk/extensions";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import type { createPageLocationFailureHandler } from "./page-location-history-entry";
import type { ModeTrail } from "./page-location-modes";
import { workbenchPageLocationsEqual } from "./page-location-normalization";
import type { createPageLocationPreparer, createPageLocationPublisher } from "./page-location-publish";
import { resolveBootLocation } from "./page-location-restoration";
import type {
  CreateWorkbenchPageLocationControllerInput,
  PersistedWorkbenchPageLocation,
  ResolvedPageLocation,
  WorkbenchPageBrowserEntry,
  WorkbenchPageHistoryState,
  WorkbenchPageNavigationResult,
} from "./page-location-types";
import {
  type createUnavailablePagePublisher,
  prepareUnavailablePage,
  reopenEmptyRoot,
  restoredUnavailableMode,
} from "./page-location-unavailable";
import { isPageHistoryState, namesProjectPage } from "./page-url-resolver";

type BootSource = "boot" | "project-switch";
type History = "push" | "replace" | "none";

interface PageLocationBootInput<Value> {
  controller: CreateWorkbenchPageLocationControllerInput<Value>;
  resetHistory(): void;
  adoptEntry(state: WorkbenchPageHistoryState): void;
  modeTrail: Pick<ModeTrail, "adopt" | "restoreProject">;
  loadMemory(projectId: string, remembered: PersistedWorkbenchPageLocation["remembered"]): void;
  consumeMemory(location: PageLocation | undefined): void;
  resolveUrl(projectId: string, entry: WorkbenchPageBrowserEntry): ResolvedPageLocation | undefined;
  normalizeStored(location: PageLocation): ResolvedPageLocation;
  restoreResolved(resolved: ResolvedPageLocation, projectId: string): ResolvedPageLocation;
  start(): ResolvedPageLocation;
  prepare: Pick<ReturnType<typeof createPageLocationPreparer<Value>>, "restore" | "open">;
  publish: ReturnType<typeof createPageLocationPublisher<Value>>;
  publishUnavailable: ReturnType<typeof createUnavailablePagePublisher<Value>>;
  missingPage(projectId: string, operation: History, modeId?: string): boolean;
  commit(
    projectId: string,
    resolved: ResolvedPageLocation,
    history: History,
    action: string,
  ): WorkbenchPageNavigationResult;
  notify(location: PageLocation): void;
  fail: ReturnType<typeof createPageLocationFailureHandler>;
}

/** Opens a project's first page: the one in the browser entry, else the last saved one, else the default. */
export const createPageLocationBoot = <Value>(input: PageLocationBootInput<Value>) => {
  const { controller, fail, normalizeStored, start } = input;
  const { registry, persistence, browser } = controller;

  const adoptEntry = (projectId: string, { state }: WorkbenchPageBrowserEntry) => {
    if (isPageHistoryState(state) && state.projectId === projectId) return input.adoptEntry(state);
    input.resetHistory();
    input.modeTrail.adopt([]);
  };

  // Nothing resolves when Main was empty. The project then opens without a page.
  const resolve = (
    projectId: string,
    persisted: PersistedWorkbenchPageLocation | undefined,
    entry: WorkbenchPageBrowserEntry | undefined,
  ) => {
    if (entry && reopenEmptyRoot(controller, projectId, input.adoptEntry, input.publishUnavailable, input.missingPage))
      return undefined;
    const url = entry && namesProjectPage(entry, projectId) ? entry : undefined;
    const fromUrl = url && input.resolveUrl(projectId, url);
    if (url && !fromUrl) throw new Error(`Cannot resolve page URL: ${url.url}`);
    const unavailableMode = restoredUnavailableMode(controller, persisted, Boolean(url));
    if (unavailableMode) {
      const state = prepareUnavailablePage(controller, projectId, unavailableMode);
      input.publishUnavailable(state, () => {}, "replace");
      return undefined;
    }
    const saved = url ? undefined : persisted?.location;
    const resolved = input.restoreResolved(resolveBootLocation(fromUrl, saved, normalizeStored, start), projectId);
    return { resolved, fromUrl: Boolean(fromUrl) };
  };

  const openFallback = (projectId: string, source: BootSource, error: unknown, selectedModeId?: string) => {
    fail(source, error);
    try {
      if (input.missingPage(projectId, "replace", selectedModeId)) return fail(source, error);
      return input.commit(projectId, start(), "replace", `${source}StartFallback`);
    } catch (fallbackError) {
      return fail(source, fallbackError);
    }
  };

  return (
    projectId: string,
    source: BootSource,
    useCurrentUrl: boolean,
    selectedModeId?: string,
  ): WorkbenchPageNavigationResult => {
    try {
      const entry = browser.current();
      adoptEntry(projectId, entry);
      const persisted = persistence.load(projectId);
      input.loadMemory(projectId, persisted?.remembered);
      // A URL wins over the saved location, but the saved project page still names the way out of an app.
      input.modeTrail.restoreProject(persisted?.rootLevel);
      const target = resolve(projectId, persisted, useCurrentUrl ? entry : undefined);
      if (!target) return fail(source, new Error("The Main page is unavailable"));
      const { resolved } = target;
      const action = source === "boot" ? "bootPageLocation" : "switchPageProject";
      const { resources } = getWorkbenchPageRegistryInternals(registry);
      const saved = workbenchPageLocationsEqual(
        persisted?.location,
        resolved.location,
        resources,
        registry.listPages(),
      );
      const state = (saved ? input.prepare.restore : input.prepare.open)(projectId, resolved, action);
      let result: WorkbenchPageNavigationResult;
      try {
        result = input.publish(projectId, state, "replace", action, () =>
          input.consumeMemory(resolved.consumeRemembered),
        );
      } catch (error) {
        return fail(source, error);
      }
      if (result.ok && target.fromUrl && !saved) input.notify(result.location);
      return result;
    } catch (error) {
      return openFallback(projectId, source, error, selectedModeId);
    }
  };
};
