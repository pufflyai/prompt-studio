import type { PageLocation, PageOpenIntent, ResourceRef } from "@pstdio/sdk/extensions";
import type { Disposable } from "../../shared/disposable";
import type { PanelLocation, WorkbenchRegion, WorkbenchWidgetPlacement } from "../layout/layout-types";
import type { PlacementIdentity } from "../layout/placement-identity";
import type { PlacementDestination, ResolvedOwnedPlacement } from "../layout/placement-reconciliation";
import {
  type OwnedPlacementState,
  openResourcePlacement,
  openStaticPlacement,
  type WorkbenchOwnedPlacementItem,
} from "./owned-placement-lifecycle";

export interface OwnedPlacementOpenInput {
  placementId: string;
  resource?: ResourceRef;
  open?: PageOpenIntent;
  title?: string;
  relatedSource?: string;
  region?: WorkbenchRegion;
  location?: PanelLocation;
}
export interface OwnedPlacementLocationContext {
  modeId: string;
  pageId?: string;
  projectId?: string;
  location?: PageLocation;
}
export interface OwnedPlacementPreparation {
  connectRuntime(listener: (destination?: PlacementDestination) => void): Disposable;
  restore?(
    context: OwnedPlacementLocationContext,
    state?: OwnedPlacementState,
    previousContext?: OwnedPlacementLocationContext,
  ): OwnedPlacementState;
  adopt?(
    modeId: string,
    placements: readonly WorkbenchWidgetPlacement[],
    state?: OwnedPlacementState,
  ): OwnedPlacementState;
  getState(): OwnedPlacementState;
  open(
    target: OwnedPlacementOpenInput,
    current?: OwnedPlacementState,
  ): { state: OwnedPlacementState; identity: PlacementIdentity };
  resolve(modeId?: string, state?: OwnedPlacementState): readonly ResolvedOwnedPlacement<WorkbenchWidgetPlacement>[];
  apply(state: OwnedPlacementState): void;
  publish(destination?: PlacementDestination): void;
  notify?(): void;
}
const preparations = new WeakMap<object, OwnedPlacementPreparation>();
export const setOwnedPlacementPreparation = (registry: object, preparation: OwnedPlacementPreparation) =>
  preparations.set(registry, preparation);
export const getOwnedPlacementPreparation = (registry: object) => {
  const preparation = preparations.get(registry);
  if (!preparation) throw new Error("Owned placement preparation is unavailable");
  return preparation;
};
export const prepareOwnedPlacement = (input: {
  label: string;
  target: OwnedPlacementOpenInput;
  item: WorkbenchOwnedPlacementItem;
  current: OwnedPlacementState;
  identityFor(instanceKey: string): PlacementIdentity;
  keyOfResource?(resource: ResourceRef): string;
  authorizeResourceReopen?(resource: ResourceRef): ResourceRef;
}) => {
  const state = {
    staticOverrides: new Map(input.current.staticOverrides),
    staticLocations: new Map(input.current.staticLocations),
    resourceInstances: new Map(input.current.resourceInstances),
  };
  const operation = {
    ...input.target,
    resource:
      input.target.resource && (input.authorizeResourceReopen?.(input.target.resource) ?? input.target.resource),
    label: input.label,
    id: input.target.placementId,
    item: input.item,
    state,
    keyOfResource: input.keyOfResource,
  };
  let instanceKey = "default";
  if (input.item.kind === "view") openStaticPlacement(operation);
  else instanceKey = openResourcePlacement(operation);
  return { state, identity: input.identityFor(instanceKey) };
};
