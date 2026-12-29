import { resourceKey } from "@pstdio/sdk/extensions";
import type { WorkbenchLayout, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { pageContextChanged } from "./page-context";
import { removeTrayPreviews } from "./tray-preview-retention";

type State = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;

/** Previews that the page opened by itself in Side or Bottom leave with it. A preview that a person opened there stays
 * until another one replaces it. */
export const departingPagePreviews = (next: State, previous: State, layout: WorkbenchLayout) => {
  if (
    !previous.activeModeId ||
    previous.projectId !== next.projectId ||
    previous.activeModeId !== next.activeModeId ||
    !pageContextChanged(next, previous)
  )
    return [];
  // Back and Forward can select a cached preview as the destination.
  const activated = new Set(next.reconciliation.activate.map((placement) => placementIdentityKey(placement.identity)));
  return Object.values(layout.regions).flatMap((region) =>
    region.widgets.filter(
      (widget) =>
        widget.tabRetention === "preview" &&
        widget.relatedSource &&
        (!widget.placementIdentity || !activated.has(placementIdentityKey(widget.placementIdentity))),
    ),
  );
};

export const closeDepartingPagePreviews = (state: State, previous: State, layout: WorkbenchLayout) =>
  removeTrayPreviews(
    state,
    previous,
    new Set(
      departingPagePreviews(state, previous, layout).flatMap((widget) => {
        if (!widget.placementIdentity) return [];
        const key = placementIdentityKey(widget.placementIdentity);
        const incoming = state.placements.find((entry) => placementIdentityKey(entry.identity) === key);
        return incoming &&
          (incoming.value.tabRetention ?? widget.tabRetention) === "preview" &&
          resourceKey(incoming.value.resource) === resourceKey(widget.resource)
          ? [key]
          : [];
      }),
    ),
  );
