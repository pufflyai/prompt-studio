import type { ResourceRef, ResourceRegistry } from "./resource-registry";

const openings = new WeakMap<ResourceRef, { epoch: string; version: number }>();

export const hasResourceReopenAuthority = (registry: ResourceRegistry, resource: ResourceRef) => {
  const opening = openings.get(resource);
  return opening?.epoch === registry.getRemovalEpoch() && !registry.wasRemovedSince(resource, opening.version);
};

/** Record an explicit open so a retained tab can adopt a recreated resource. */
export const authorizeResourceReopen = (registry: ResourceRegistry, resource: ResourceRef) => {
  if (!registry.wasRemovedSince(resource, 0) || hasResourceReopenAuthority(registry, resource)) return resource;
  const opened = { ...resource };
  openings.set(opened, { epoch: registry.getRemovalEpoch(), version: registry.getRemovalVersion() });
  return opened;
};

export const preserveResourceReopenAuthority = (original: ResourceRef, canonical: ResourceRef) => {
  const opening = openings.get(original);
  if (opening) openings.set(canonical, opening);
  return canonical;
};
