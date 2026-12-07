import type { PageLocation, PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { pageSlots } from "../../registries/pages/page-main";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { pageStateKey } from "../../registries/pages/page-state-key";
import type { WorkbenchCore } from "../../workbench-core-types";
import { viewerResourceKey } from "./displayed-viewers";

type PageViewer = Extract<PlacementIdentity, { kind: "page" }>;

const pageViewerStates = (core: WorkbenchCore, identity: PageViewer) =>
  Object.entries(core.pages.store.getState().pageStates).filter(
    ([key]) => key === identity.pageId || key.startsWith(`${identity.pageId}|`),
  );

/** Pinned page viewers keep their authority while their page's layout is cached. */
export const retainedViewerSource = (core: WorkbenchCore, identity: PlacementIdentity) => {
  if (identity.kind !== "page") return undefined;
  return pageViewerStates(core, identity)
    .flatMap(([, page]) => page.resourceInstances[identity.slotId] ?? [])
    .find((entry) => entry.instanceKey === identity.instanceKey);
};

/** A contextual slot can have the same placement identity in several page states. */
export const captureRetainedViewer = (
  core: WorkbenchCore,
  identity: PlacementIdentity,
  location: PageLocation | undefined,
  resource: ResourceRef | undefined,
) => {
  if (identity.kind !== "page") return;
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((candidate) => candidate.id === identity.slotId);
  if (!page || !slot) return;
  const key = pageStateKey(page, location, getWorkbenchPageRegistryInternals(core.pages).resources);
  const removalVersion = core.resources.getRemovalVersion();
  const resourceKey = resource && viewerResourceKey(core, resource, identity);
  return () => {
    if (core.pages.getPage(identity.pageId) !== page) return false;
    if (resource && core.resources.wasRemovedSince(resource, removalVersion)) return false;
    const owner = core.pages.store.getState().pageStates[key];
    if (slot.item.kind === "view") return owner?.openStaticSlotIds.includes(identity.slotId) === true;
    return (
      owner?.resourceInstances[identity.slotId]?.some(
        (instance) =>
          instance.instanceKey === identity.instanceKey &&
          viewerResourceKey(core, instance.resource, identity) === resourceKey,
      ) === true
    );
  };
};
