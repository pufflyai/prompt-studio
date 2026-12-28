import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchWidgetPlacement } from "../layout/layout-types";
import type { OwnedPlacementState, WorkbenchOwnedPlacementItem } from "./owned-placement-lifecycle";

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
      return [
        {
          instanceKey: candidate.placementIdentity.instanceKey,
          resource: candidate.resource,
          section: candidate.section,
          position: candidate.position,
          pageContext: candidate.pageContext,
          title: candidate.title,
          ...(candidate.tabRetention !== "persistent" && candidate.relatedSource
            ? { relatedSource: candidate.relatedSource }
            : {}),
          // Only a pinned tab is saved as persistent. A panel that kept to one item saved no retention.
          open: candidate.tabRetention === "persistent" ? ("pin" as const) : ("preview" as const),
        },
      ];
    });
    state.resourceInstances.set(placement.id, instances);
  }
  return state;
};
