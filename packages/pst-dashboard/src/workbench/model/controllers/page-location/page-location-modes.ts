import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import { workbenchModes } from "pst-api-contracts";
import type { WorkbenchPageContribution } from "../../registries/pages/page-registry";
import type { NavigationLevelModes } from "./navigation-level";
import { workbenchPageRefKey } from "./page-location-normalization";
import type { ModeVisit, ResolvedPageLocation } from "./page-location-types";

const projectModeId = workbenchModes.project.id;

export const isProjectMode = (modeId: string | undefined) => modeId === projectModeId;

export const inAppMode = (state: { projectId?: string; activeModeId?: string }) =>
  Boolean(state.projectId && state.activeModeId) && !isProjectMode(state.activeModeId);

/** A project root without a page belongs to the project, so no app's layout can surround it. */
export const emptyRootMode = (modes: NavigationLevelModes, currentModeId: string | undefined) =>
  modes.getMode(projectModeId) ? projectModeId : currentModeId;

/** Main can be empty because its page moved to another panel. Only a mode that keeps the Sidenav restores that. */
export const restoredEmptyRootMode = (modes: NavigationLevelModes, savedModeId: string) =>
  modes.getMode(savedModeId)?.chrome?.sidenav === undefined ? savedModeId : emptyRootMode(modes, savedModeId);

interface ModeTrailInput {
  pages(): readonly WorkbenchPageContribution[];
  resolve(location: PageLocation): ResolvedPageLocation;
  resourceKey(resource: ResourceRef): string;
  start(): ResolvedPageLocation;
  index(): number;
  go(delta: number): boolean;
}

interface ModeState {
  activeModeId?: string;
  location?: PageLocation;
}

const usesResource = (location: PageLocation | undefined, matches: (resource: ResourceRef) => boolean): boolean => {
  if (!location) return false;
  return Boolean(location.resource && matches(location.resource)) || usesResource(location.parent, matches);
};

// Holds the ways out of an app mode for the active project: the last location in the project mode, and
// the entry where the user left each mode on the way to the current history entry.
export const createModeTrail = (input: ModeTrailInput) => {
  let project: PageLocation | undefined;
  let visits: readonly ModeVisit[] = [];
  let leavingTo: readonly ModeVisit[] | undefined;

  const modeOf = (location: PageLocation) =>
    input.pages().find((page) => workbenchPageRefKey(page.ref) === workbenchPageRefKey(location.page))?.modeId;

  // A saved location stops resolving once its page is gone.
  const resolve = (location: PageLocation) => {
    try {
      return input.resolve(location);
    } catch {
      return undefined;
    }
  };

  const projectTarget = () => {
    const remembered = project && resolve(project);
    // Its page can have moved into an app since it was saved. Leaving that app would then lead back into it.
    if (remembered && isProjectMode(modeOf(remembered.location))) return remembered;
    const first = input.start();
    // A project can start in an app. Its empty root is then the only place outside of it.
    if (!isProjectMode(modeOf(first.location))) throw new Error("The project has no page outside its apps");
    return first;
  };
  const opens = (visit: ModeVisit) => !visit.location || Boolean(resolve(visit.location));

  return {
    projectTarget,

    restoreProject(location: PageLocation | undefined) {
      project = location;
    },

    /** Take over the trail stored with the history entry the user moved to. */
    adopt(next: readonly ModeVisit[]) {
      visits = next;
    },

    /** The trail the next history entry carries. Pure, because the browser write can still fail. */
    next(previous: ModeState, modeId: string | undefined, history: "push" | "replace" | "none") {
      if (isProjectMode(modeId)) return [];
      if (leavingTo) return leavingTo;
      if (history !== "push" || !previous.activeModeId || previous.activeModeId === modeId) return visits;
      const visit = { index: input.index(), ...(previous.location ? { location: previous.location } : {}) };
      if (isProjectMode(previous.activeModeId)) return [visit];
      return [...visits.filter(({ location }) => !location || modeOf(location) !== modeId), visit];
    },

    remember(location: PageLocation, next: readonly ModeVisit[]) {
      visits = next;
      for (let current: PageLocation | undefined = location; current; current = current.parent) {
        if (!isProjectMode(modeOf(current))) continue;
        project = current;
        break;
      }
      return project;
    },

    /** The project root itself is now the last place in the project mode. */
    clear() {
      project = undefined;
      visits = [];
    },

    forget(resource: ResourceRef) {
      const removed = input.resourceKey(resource);
      const uses = (location: PageLocation | undefined) =>
        usesResource(location, (candidate) => input.resourceKey(candidate) === removed);
      visits = visits.filter(({ location }) => !uses(location));
      if (!uses(project)) return false;
      project = undefined;
      return true;
    },

    /**
     * Go to where the user left the previous mode, or to the project when that is unknown. Moving through
     * the history keeps Back and this way out in step. A new entry would make Back reopen the app just left.
     */
    leave<Result>(open: (target: () => ResolvedPageLocation) => Result) {
      let index = visits.length - 1;
      while (index >= 0 && !opens(visits[index]!)) index--;
      const visit = visits[index];
      if (visit && input.go(visit.index - input.index())) return;
      leavingTo = visits.slice(0, Math.max(index, 0));
      try {
        open(() => (visit?.location ? input.resolve(visit.location) : projectTarget()));
      } finally {
        leavingTo = undefined;
      }
    },
  };
};

export type ModeTrail = ReturnType<typeof createModeTrail>;
