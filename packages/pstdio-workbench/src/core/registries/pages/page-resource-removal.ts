import type { PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { placementIdentityKey } from "../layout/placement-reconciliation";
import { removeLocationResources, removeViewContextResources } from "./page-location-resource-removal";
import { isSingleViewPage, primarySlot } from "./page-main";
import type { WorkbenchPageRegistryStoreState, WorkbenchPageResourceCodec } from "./page-registry-types";
import { pageStateKey } from "./page-state-key";

/** Reconcile the state owner, including pages that have no current layout widgets. */
export const removePageResource = <Value>(
  state: WorkbenchPageRegistryStoreState<Value>,
  resource: ResourceRef,
  resources: WorkbenchPageResourceCodec,
  retained: readonly PlacementIdentity[],
) => {
  const key = (value: ResourceRef) => resources.toUri(resources.normalize(value));
  const removedKey = key(resource);
  let referenced = false;
  const matches = (candidate: ResourceRef) => {
    const match = key(candidate) === removedKey;
    if (match) referenced = true;
    return match;
  };
  const keep = new Set(retained.map(placementIdentityKey));
  const pageStates = Object.fromEntries(
    Object.entries(state.pageStates).map(([stateKey, current]) => {
      const pageId = Object.keys(state.pages).find((id) => stateKey === id || stateKey.startsWith(`${id}|`));
      if (!pageId) return [stateKey, current];
      const resourceInstances = Object.fromEntries(
        Object.entries(current.resourceInstances).map(([slotId, instances]) => [
          slotId,
          instances
            .filter(
              (instance) =>
                !matches(instance.resource) ||
                keep.has(
                  placementIdentityKey({
                    kind: "page",
                    pageId,
                    slotId,
                    instanceKey: instance.instanceKey,
                  }),
                ),
            )
            .map((instance) => removeViewContextResources(instance, Object.values(state.pages), matches)),
        ]),
      );
      const primary = primarySlot(state.pages[pageId]!);
      const remaining = primary ? (resourceInstances[primary.id] ?? []) : [];
      let activePrimaryInstanceKey = current.activePrimaryInstanceKey;
      if (
        primary?.item.kind === "binding" &&
        !remaining.some((instance) => instance.instanceKey === activePrimaryInstanceKey)
      ) {
        activePrimaryInstanceKey = remaining.at(-1)?.instanceKey;
      }
      const ownerResource = current.ownerResource && matches(current.ownerResource) ? undefined : current.ownerResource;
      return [stateKey, { ...current, ownerResource, resourceInstances, activePrimaryInstanceKey }];
    }),
  );
  let location = state.location;
  const page = state.activePageId ? state.pages[state.activePageId] : undefined;
  if (page && location?.resource && matches(location.resource)) {
    const current = pageStates[pageStateKey(page, location, resources)];
    const primary = primarySlot(page);
    const remaining = primary ? (current?.resourceInstances[primary.id] ?? []) : [];
    const active = remaining.find((instance) => instance.instanceKey === current?.activePrimaryInstanceKey);
    if (active) location = { ...location, resource: active.resource, section: active.section };
    else if (isSingleViewPage(page) && page.main.empty) {
      const { resource: _resource, section: _section, position: _position, ...landing } = location;
      location = landing;
    } else if (location.parent)
      location = removeLocationResources(location.parent, Object.values(state.pages), matches);
    else if (page.parentId) location = { page: state.pages[page.parentId]!.ref };
  }
  if (location?.parent)
    location = {
      ...location,
      parent: removeLocationResources(location.parent, Object.values(state.pages), matches),
    };
  return { pageStates, location, referenced };
};
