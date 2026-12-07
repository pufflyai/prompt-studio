import type { PageLocation, PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import { pageSlots } from "../../registries/pages/page-main";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { pageStateKey } from "../../registries/pages/page-state-key";
import type { WorkbenchCore } from "../../workbench-core-types";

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

/** A contextual static tab can have the same placement identity in several page states. */
export const captureRetainedStaticViewer = (
  core: WorkbenchCore,
  identity: PlacementIdentity,
  location: PageLocation | undefined,
  resource: ResourceRef | undefined,
) => {
  if (identity.kind !== "page") return;
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((candidate) => candidate.id === identity.slotId);
  if (!page || slot?.item.kind !== "view") return;
  const key = pageStateKey(page, location, getWorkbenchPageRegistryInternals(core.pages).resources);
  const removalVersion = core.resources.getRemovalVersion();
  return () =>
    core.pages.getPage(identity.pageId) === page &&
    core.pages.store.getState().pageStates[key]?.openStaticSlotIds.includes(identity.slotId) === true &&
    (!resource || !core.resources.wasRemovedSince(resource, removalVersion));
};
