import type { ResourceRef } from "@pstdio/sdk/extensions";
import { pageResourceStorageKey } from "pst-api-contracts";
import type { PlacementIdentity } from "../layout/placement-identity";
import { placementIdentityKey } from "../layout/placement-reconciliation";
import { pageContentIdentity } from "./page-content";
import { removeLocationResources, removeViewContextResources } from "./page-location-resource-removal";
import type { WorkbenchPageRegistryStoreState, WorkbenchPageResourceCodec } from "./page-registry-types";
import { isPageStateOf, pageStateKey } from "./page-state-key";

/** Reconcile the state owner, including pages that have no current layout widgets. */
export const removePageResource = <Value>(
  state: WorkbenchPageRegistryStoreState<Value>,
  resource: ResourceRef,
  resources: WorkbenchPageResourceCodec,
  retained: readonly PlacementIdentity[],
) => {
  const pages = Object.values(state.pages);
  const key = (value: ResourceRef) => pageResourceStorageKey(resources.normalize(value), resources);
  const removedKey = key(resource);
  const matches = (candidate: ResourceRef) => key(candidate) === removedKey;
  const keep = new Set(retained.map(placementIdentityKey));
  let referenced = false;
  const pageStates = Object.fromEntries(
    Object.entries(state.pageStates).flatMap(([stateKey, content]) => {
      const page = pages.find(({ id }) => isPageStateOf(id, stateKey));
      if (page && content.resource && matches(content.resource)) {
        referenced = true;
        if (!keep.has(placementIdentityKey(pageContentIdentity(page.id, content.instanceKey)))) return [];
      }
      return [[stateKey, removeViewContextResources(content, pages, matches)]];
    }),
  );
  let { location } = state;
  const page = state.pages[state.activePageId ?? ""];
  if (
    page &&
    location?.resource &&
    matches(location.resource) &&
    !pageStates[pageStateKey(page, location, resources)]
  ) {
    const parent = location.parent ?? (page.parentId ? { page: state.pages[page.parentId]!.ref } : undefined);
    // A page that needs a resource and has nowhere to return to stays where it is.
    if (page.empty) location = removeLocationResources(location, pages, matches);
    else if (parent) location = removeLocationResources({ ...location, parent }, pages, matches);
  }
  if (location?.parent) location = { ...location, parent: removeLocationResources(location.parent, pages, matches) };
  return { pageStates, location, referenced };
};
