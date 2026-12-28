import { type PlacementIdentity, resourceKey } from "@pstdio/sdk/extensions";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchWidgetPlacement } from "../layout/layout-types";
import type { OwnedPlacementState, WorkbenchOwnedPlacementItem } from "./owned-placement-lifecycle";
import { SINGLE_RESOURCE_INSTANCE_KEY } from "./placement-instance-key";

export const restoreOwnedPlacementState = (input: {
  state: OwnedPlacementState;
  declarations: readonly { id: string; item: WorkbenchOwnedPlacementItem }[];
  saved: readonly WorkbenchWidgetPlacement[];
  owns(identity: PlacementIdentity): boolean;
}) => {
  const state = {
    staticOverrides: new Map(input.state.staticOverrides),
    staticLocations: new Map(input.state.staticLocations),
    resourceInstances: new Map(input.state.resourceInstances),
  };
  for (const placement of input.declarations) {
    const saved = input.saved.filter((candidate) => {
      const identity = candidate.placementIdentity;
      return identity && input.owns(identity) && identity.kind !== "page" && identity.placementId === placement.id;
    });
    if (placement.item.kind === "view") {
      state.staticOverrides.set(placement.id, saved.length ? "open" : "closed");
      const current = saved[0];
      if (current)
        state.staticLocations.set(placement.id, {
          section: current.section,
          position: current.position,
          pageContext: current.pageContext,
        });
      else state.staticLocations.delete(placement.id);
      continue;
    }
    const binding = placement.item.binding;
    const instances = saved.flatMap((candidate) => {
      if (
        !candidate.resource ||
        !candidate.placementIdentity ||
        !resourceMatchesConstraint(binding, candidate.resource)
      )
        return [];
      // A panel that kept to one item was saved as pinned under this key, although nobody pinned it.
      const single = candidate.placementIdentity.instanceKey === SINGLE_RESOURCE_INSTANCE_KEY;
      return [
        {
          instanceKey: single ? resourceKey(candidate.resource) : candidate.placementIdentity.instanceKey,
          resource: candidate.resource,
          section: candidate.section,
          position: candidate.position,
          pageContext: candidate.pageContext,
          title: candidate.title,
          ...(candidate.tabRetention === "preview" && candidate.relatedSource
            ? { relatedSource: candidate.relatedSource }
            : {}),
          open: single || candidate.tabRetention === "preview" ? ("preview" as const) : ("pin" as const),
        },
      ];
    });
    state.resourceInstances.set(placement.id, instances);
  }
  return state;
};
