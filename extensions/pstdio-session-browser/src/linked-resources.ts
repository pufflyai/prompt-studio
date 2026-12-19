import {
  type ExtensionContextBase,
  type LinkedResourceResolution,
  l10n,
  type RendererContext,
  type ResourceRef,
  resourceKey,
  type TreeViewSection,
} from "@pstdio/sdk/extensions";
import { resourceLinkTarget } from "./resource-link-target";

const sectionFor = (type: string): TreeViewSection => {
  const words = type.replace(/[-_]+/g, " ").replace(/^[a-z]{2} /, (word) => word.toUpperCase());
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return {
    id: `resource-type:${type}`,
    label: l10n(`links.${type}s`, label.endsWith("s") ? label : `${label}s`),
    collapsible: true,
    defaultExpanded: true,
    nodes: [],
  };
};

const resolveLinks = async (resources: ExtensionContextBase["resources"], refs: ResourceRef[]) => {
  const resolved = new Map<string, LinkedResourceResolution>();
  for (let offset = 0; offset < refs.length; offset += 100) {
    const batch = refs.slice(offset, offset + 100);
    for (const item of await resources.resolveOpenings(batch, { includeWeb: true }))
      resolved.set(resourceKey(item.resource), item);
    const missing = batch.filter((ref) => !resolved.get(resourceKey(ref))?.target);
    if (missing.length)
      for (const item of await resources.resolveMany(missing, { includeWeb: true }))
        resolved.set(resourceKey(item.resource), item);
  }
  return resolved;
};

export const listSessionLinks = async (
  ctx: Pick<ExtensionContextBase, "resources" | "projectId">,
  input: { renderer?: RendererContext },
) => {
  const selected = input.renderer?.resource;
  // A new session draft has no saved record, so it cannot have links yet.
  if (!selected) return [];
  const resource = {
    ...selected,
    projectId: selected.projectId ?? ctx.projectId,
    extensionId: selected.extensionId ?? "pstdio",
  };
  if (resource.extensionId === "pstdio" && resource.type === "session-draft") return [];
  const key = resourceKey(resource);
  const peers = new Map<string, ResourceRef>();
  let cursor: string | undefined;
  do {
    const page = await ctx.resources.queryAnchors({ resource, direction: "both", limit: 100, cursor });
    for (const edge of page.items) {
      const peer = resourceKey(edge.source) === key ? edge.target : edge.source;
      if (resourceKey(peer) !== key) peers.set(resourceKey(peer), peer);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  const refs = [...peers.values()];
  const resolved = await resolveLinks(ctx.resources, refs);
  const sections = new Map<string, TreeViewSection>();
  for (const ref of refs) {
    const resolution = resolved.get(resourceKey(ref));
    const peer = { ...ref, ...resolution?.resource };
    const target = resolution?.target;
    const section = sections.get(peer.type) ?? sectionFor(peer.type);
    section.nodes.push({
      id: resourceKey(peer),
      label: peer.label ?? peer.shorthand ?? l10n("links.unavailable", "Unavailable resource"),
      icon: peer.icon ?? "link",
      resource: peer,
      target: target && resourceLinkTarget(target),
      disabled: !target,
    });
    sections.set(peer.type, section);
  }
  return [...sections.values()];
};
