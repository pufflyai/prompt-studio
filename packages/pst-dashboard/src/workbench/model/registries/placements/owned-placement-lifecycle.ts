import type { PageOpenIntent, PlacementItem } from "@pstdio/sdk/extensions";
import { contributionRefId, resourceKey } from "@pstdio/sdk/extensions";
import type { PageSlotItem } from "pst-api-contracts/extension-kernel";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import { type PanelLocation, type WorkbenchRegion, workbenchPanelRegions } from "../layout/layout-types";
import type { ResourceRef } from "../resources/resource-registry";
export type WorkbenchOwnedPlacementItem = PlacementItem;
export const placementItemForRegion = (item: PlacementItem, region: WorkbenchRegion) => {
  if (item.kind === "view" && item.presence === "fixed" && workbenchPanelRegions.some((panel) => panel === region)) {
    return { ...item, presence: "open" as const };
  }
  return { ...item };
};
export const staticPlacementClosable = (item: PlacementItem) => item.kind !== "view" || item.presence !== "fixed";
/** Panels open each resource in its own tab. A panel of a page in the old form can keep to a single one. */
export const opensTabPerResource = (item: PlacementItem | PageSlotItem | undefined) =>
  item?.kind === "binding" && !("cardinality" in item.binding && item.binding.cardinality === "one");
export const placementItemViewId = (item: PlacementItem) =>
  contributionRefId(item.kind === "view" ? item.view : item.binding.view);
/** A user's explicit open or close of an optional static placement. */
export type StaticPlacementOverride = "open" | "closed";
export interface OwnedResourceInstance extends PanelLocation {
  instanceKey: string;
  resource: ResourceRef;
  open?: PageOpenIntent;
  title?: string;
  relatedSource?: string;
}
export interface OwnedPlacementState {
  staticOverrides: Map<string, StaticPlacementOverride>;
  staticLocations?: Map<string, PanelLocation>;
  resourceInstances: Map<string, readonly OwnedResourceInstance[]>;
}
export const createOwnedPlacementState = (): OwnedPlacementState => ({
  staticOverrides: new Map(),
  resourceInstances: new Map(),
});
export const isStaticPlacementOpen = (item: WorkbenchOwnedPlacementItem, state: OwnedPlacementState, id: string) => {
  if (item.kind !== "view") return false;
  if (item.presence === "fixed") return true;
  return (state.staticOverrides.get(id) ?? item.presence) === "open";
};
export const validateOwnedPlacementItem = (label: string, id: string, item: WorkbenchOwnedPlacementItem) => {
  if (item.kind === "binding" && item.binding.kinds.length === 0) {
    throw new Error(`${label} "${id}" must bind at least one resource kind`);
  }
};
export const openStaticPlacement = (input: {
  label: string;
  id: string;
  item: WorkbenchOwnedPlacementItem;
  state: OwnedPlacementState;
  resource?: ResourceRef;
  open?: PageOpenIntent;
  location?: PanelLocation;
}) => {
  const { id, item, label, state } = input;
  if (item.kind !== "view") throw new Error(`${label} "${id}" is not a static placement`);
  if (input.resource) throw new Error(`${label} "${id}" does not accept a resource`);
  if (input.open) throw new Error(`${label} "${id}" does not accept an open intent`);
  if (item.presence !== "fixed") state.staticOverrides.set(id, "open");
  if (input.location) {
    state.staticLocations ??= new Map();
    state.staticLocations.set(id, input.location);
  }
};
export const closeStaticPlacement = (input: {
  label: string;
  id: string;
  item: WorkbenchOwnedPlacementItem;
  state: OwnedPlacementState;
}) => {
  const { id, item, label, state } = input;
  if (item.kind !== "view") throw new Error(`${label} "${id}" is not a static placement`);
  if (item.presence === "fixed") throw new Error(`${label} "${id}" is fixed and cannot close`);
  state.staticOverrides.set(id, "closed");
  state.staticLocations?.delete(id);
};
const retainResourceInstances = (
  current: readonly OwnedResourceInstance[],
  next: OwnedResourceInstance,
): readonly OwnedResourceInstance[] => {
  const existing = current.find((candidate) => candidate.instanceKey === next.instanceKey);
  const open: PageOpenIntent = existing?.open === "pin" || next.open === "pin" ? "pin" : "preview";
  const retained = current.filter((candidate) => candidate.instanceKey !== next.instanceKey);
  return [...retained, { viewTab: existing?.viewTab, ...next, open }];
};
// An instance keeps the key it opened with while updates change its resource, so an open
// resource is found by what the instance shows now. A new instance never reuses a taken key.
const resourceInstanceKey = (
  current: readonly OwnedResourceInstance[],
  resource: ResourceRef,
  keyOfResource: (resource: ResourceRef) => string = resourceKey,
) => {
  const key = keyOfResource(resource);
  const shown = current.find((instance) => keyOfResource(instance.resource) === key);
  if (shown) return shown.instanceKey;
  const taken = new Set(current.map((instance) => instance.instanceKey));
  let instanceKey = key;
  for (let suffix = 2; taken.has(instanceKey); suffix += 1) instanceKey = `${key}#${suffix}`;
  return instanceKey;
};
export const openResourcePlacement = (input: {
  label: string;
  id: string;
  item: WorkbenchOwnedPlacementItem;
  state: OwnedPlacementState;
  resource?: ResourceRef;
  open?: PageOpenIntent;
  title?: string;
  relatedSource?: string;
  location?: PanelLocation;
  keyOfResource?(resource: ResourceRef): string;
}) => {
  const { id, item, label, state } = input;
  if (item.kind !== "binding") throw new Error(`${label} "${id}" is not resource-backed`);
  if (!input.resource) throw new Error(`${label} "${id}" requires a resource`);
  if (!resourceMatchesConstraint(item.binding, input.resource)) {
    throw new Error(`${label} "${id}" does not accept resource kind "${input.resource.type}"`);
  }
  const current = state.resourceInstances.get(id) ?? [];
  const instance: OwnedResourceInstance = {
    instanceKey: resourceInstanceKey(current, input.resource, input.keyOfResource),
    resource: input.resource,
    ...input.location,
    open: input.open ?? ("preview" as const),
    ...(input.title ? { title: input.title } : {}),
    ...(input.relatedSource && input.open !== "pin" ? { relatedSource: input.relatedSource } : {}),
  };
  state.resourceInstances.set(id, retainResourceInstances(current, instance));
  return instance.instanceKey;
};
export const closeOwnedPlacementInstance = (input: {
  label: string;
  id: string;
  item: WorkbenchOwnedPlacementItem;
  state: OwnedPlacementState;
  instanceKey: string;
}) => {
  if (input.instanceKey === "default") {
    closeStaticPlacement(input);
    return true;
  }
  const current = input.state.resourceInstances.get(input.id) ?? [];
  const next = current.filter((instance) => instance.instanceKey !== input.instanceKey);
  if (next.length === current.length) return false;
  input.state.resourceInstances.set(input.id, next);
  return true;
};
export const updateResourcePlacementInstance = (input: {
  label: string;
  id: string;
  item: WorkbenchOwnedPlacementItem;
  state: OwnedPlacementState;
  instanceKey: string;
  resource?: ResourceRef;
  title?: string;
  open?: PageOpenIntent;
  location?: PanelLocation;
  viewTab?: string;
  keyOfResource?(resource: ResourceRef): string;
}) => {
  const { id, item, label, state } = input;
  if (item.kind === "view") {
    if (input.location) {
      state.staticLocations ??= new Map();
      state.staticLocations.set(id, { ...state.staticLocations.get(id), ...input.location });
    }
    if ("viewTab" in input) {
      state.staticLocations ??= new Map();
      state.staticLocations.set(id, { ...state.staticLocations.get(id), viewTab: input.viewTab });
    }
    return;
  }
  if (input.instanceKey === "default" || item.kind !== "binding") return;
  if (input.resource && !resourceMatchesConstraint(item.binding, input.resource)) {
    throw new Error(`${label} "${id}" does not accept resource kind "${input.resource.type}"`);
  }
  const instances = state.resourceInstances.get(id) ?? [];
  const keyOfResource = input.keyOfResource ?? resourceKey;
  const namesSection = input.location !== undefined && "viewTab" in input.location;
  state.resourceInstances.set(
    id,
    instances.map((instance) => {
      if (instance.instanceKey !== input.instanceKey) return instance;
      const changedResource = Boolean(
        input.resource && keyOfResource(input.resource) !== keyOfResource(instance.resource),
      );
      const location = (input.location || changedResource) && {
        section: input.location?.section,
        position: input.location?.position,
        pageContext: input.location?.pageContext ?? instance.pageContext,
        ...(changedResource || namesSection ? { viewTab: input.location?.viewTab } : {}),
      };
      return {
        ...instance,
        ...location,
        ...(input.open ? { open: input.open } : {}),
        ...(input.open || changedResource ? { relatedSource: undefined } : {}),
        ...(input.resource ? { resource: input.resource } : {}),
        ...(input.title === undefined ? {} : { title: input.title }),
        ...("viewTab" in input ? { viewTab: input.viewTab } : {}),
      };
    }),
  );
};
export const clearOwnedPlacementState = (state: OwnedPlacementState, id: string) => {
  state.staticOverrides.delete(id);
  state.staticLocations?.delete(id);
  state.resourceInstances.delete(id);
};
