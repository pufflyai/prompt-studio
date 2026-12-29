import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchWidgetPlacement } from "../layout/layout-types";
import type { PlacementIdentity } from "../layout/placement-identity";
import type { OwnedPlacementState, WorkbenchOwnedPlacementItem } from "./owned-placement-lifecycle";

export const restoreOwnedPlacementState = (input: {
  state: OwnedPlacementState;
  declarations: readonly { id: string; item: WorkbenchOwnedPlacementItem }[];
  saved: readonly WorkbenchWidgetPlacement[];
  /** Placements the saved layout knew. Others keep their declared presence. Omit when it knew them all. */
  known?: readonly string[];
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
      if (!saved.length && input.known && !input.known.includes(placement.id)) continue;
      state.staticOverrides.set(placement.id, saved.length ? "open" : "closed");
      const current = saved[0];
      if (current)
        state.staticLocations.set(placement.id, {
          section: current.section,
          position: current.position,
          pageContext: current.pageContext,
          viewTab: current.viewTab,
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
          viewTab: candidate.viewTab,
          title: candidate.title,
          ...(candidate.tabRetention === "preview" && candidate.relatedSource
            ? { relatedSource: candidate.relatedSource }
            : {}),
          open: candidate.tabRetention === "preview" ? ("preview" as const) : ("pin" as const),
        },
      ];
    });
    state.resourceInstances.set(placement.id, instances);
  }
  return state;
};
