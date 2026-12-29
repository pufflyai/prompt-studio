import {
  composeOwnedPlacements,
  type ResolvedOwnedPlacement,
  reconcileOwnedPlacements,
} from "../layout/placement-reconciliation";
import { pageContentIdentity, pageContentPlacement } from "./page-content";
import { pageContentState } from "./page-content-state";
import type { WorkbenchPageLocationCommitInput } from "./page-registry-internals";
import { type PageRegistryCommitInput, resolveModePlacementSet } from "./page-registry-state";
import type { CreateWorkbenchPageRegistryInput, WorkbenchPageRegistryStoreState } from "./page-registry-types";
import { pageStateKey } from "./page-state-key";

export interface PreparedOwnedPlacements<Value> {
  shell?: readonly ResolvedOwnedPlacement<Value>[];
  mode: readonly ResolvedOwnedPlacement<Value>[];
}

export const createPagePreparation = <Value>(input: CreateWorkbenchPageRegistryInput<Value>) => {
  const requirePage = (current: WorkbenchPageRegistryStoreState<Value>, pageId: string) => {
    const page = current.pages[pageId];
    if (!page) throw new Error(`Unknown page: ${pageId}`);
    return page;
  };
  const compose = (
    current: WorkbenchPageRegistryStoreState<Value>,
    next: PageRegistryCommitInput<Value>,
    owned?: PreparedOwnedPlacements<Value>,
  ) => {
    const page = next.activePageId ? current.pages[next.activePageId] : undefined;
    const content = page && next.pageStates[pageStateKey(page, next.location, input.resources)];
    if (next.activeModeId) input.validateMode?.(next.activeModeId);
    const modePlacements =
      owned?.mode ??
      resolveModePlacementSet({
        current,
        modeId: next.activeModeId,
        desired: next.modePlacements,
        location: next.location,
        projectId: next.projectId,
        pageId: next.activePageId,
        resolveModePlacements: input.resolveModePlacements,
      });
    if (
      next.activeModeId &&
      modePlacements?.some(
        (placement) => placement.identity.kind !== "mode" || placement.identity.modeId !== next.activeModeId,
      )
    )
      throw new Error(`Mode placement owner does not match active mode: ${next.activeModeId}`);
    const shell =
      owned?.shell ??
      input.resolveShellPlacements(
        next.activeModeId
          ? { modeId: next.activeModeId, pageId: next.activePageId, projectId: next.projectId, location: next.location }
          : undefined,
      );
    const composed = composeOwnedPlacements({
      shell,
      mode: modePlacements,
      ...(page && content
        ? {
            page: [
              pageContentPlacement({
                page,
                content,
                pageOwnerLocation: next.location,
                resolvePagePlacement: input.resolvePagePlacement,
              }),
            ],
          }
        : {}),
    });
    const reconciliation = reconcileOwnedPlacements({
      current: current.placements,
      desired: composed.placements,
      destinations: next.destinations,
      activate: next.activate,
      valuesEqual: input.valuesEqual,
    });
    return {
      ...current,
      pageStates: next.pageStates,
      projectId: next.projectId,
      location: next.location,
      activePageId: next.activePageId,
      activeModeId: next.activeModeId,
      placements: composed.placements,
      reconciliation,
    };
  };
  const location = (
    target: WorkbenchPageLocationCommitInput,
    current: WorkbenchPageRegistryStoreState<Value>,
    owned?: PreparedOwnedPlacements<Value>,
  ) => {
    const page = requirePage(current, target.pageId);
    const content = pageContentState(page, target, current, input.resources);
    const key = pageStateKey(page, target.location, input.resources);
    const { [key]: _previous, ...pageStates } = target.pageStates ?? current.pageStates;
    return compose(
      current,
      {
        pageStates: content ? { ...pageStates, [key]: content } : pageStates,
        projectId: target.projectId,
        location: target.location,
        activePageId: page.id,
        activeModeId: page.modeId,
        activate: content ? [pageContentIdentity(page.id, content.instanceKey)] : [],
        action: target.action,
      },
      owned,
    );
  };
  return { compose, location };
};
