import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import { pageSlots } from "../../registries/pages/page-main";
import { ownsStaticPageInstance } from "../../registries/pages/page-state-key";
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

export const retainedStaticViewerSource = (core: WorkbenchCore, identity: PlacementIdentity) => {
  if (identity.kind !== "page") return undefined;
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((candidate) => candidate.id === identity.slotId);
  if (slot?.item.kind !== "view") return undefined;
  const retained = pageViewerStates(core, identity).find(
    ([key, state]) =>
      ownsStaticPageInstance(key, identity.pageId, identity.instanceKey) &&
      state.openStaticSlotIds.includes(identity.slotId) &&
      (identity.instanceKey === "default" || state.ownerResource) &&
      slot.isAvailable?.(state.ownerResource) !== false,
  );
  return retained && { resource: retained[1].ownerResource };
};
