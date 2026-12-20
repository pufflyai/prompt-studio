import type { ResourceAnchor, ResourceRef, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { JsonObject } from "pstdio-records";
import { coreItemReference } from "../../records/references";
import { linkFlags, linkObject } from "../links-state";
import { isPrivateHostAnchor, type LocalResource, validHostAnchor } from "../links-types";

export const hostReference = (ref: ResourceRef) => {
  if (!isPrivateHostAnchor(ref)) throw new Error("Invalid private host reference");
  if (ref.type === "project") return coreItemReference("core", "project", "project");
  // Upgrade reviews are host files, so they have no Records item to validate.
  return { target: `${ref.type}:${ref.id}`, details: { localTarget: { type: ref.type, id: ref.id } } };
};
export const hostEndpoint = (projectId: string, ref: ResourceRef) => ({
  projectId,
  extensionId: "pstdio",
  type: ref.type,
  id: ref.id,
});

const clearDirections = (
  links: JsonObject,
  address: string,
  direction: "fromTarget" | "fromItem",
  preserve?: string,
) => {
  const opposite = direction === "fromTarget" ? "fromItem" : "fromTarget";
  const removed: ResourceRole[] = [];
  for (const [old, value] of Object.entries(links)) {
    if (old === preserve || old.slice(old.indexOf(":") + 1) !== address || !linkFlags(value)[direction]) continue;
    if (linkFlags(value)[opposite]) delete linkObject(value)![direction];
    else delete links[old];
    removed.push(old.slice(0, old.indexOf(":")) as ResourceRole);
  }
  return removed;
};
// Host anchors are addresses only. Keeping both directions on the history
// item avoids disclosing a member's activity in shared project metadata.
export const changeHostAnchor = (
  resource: LocalResource,
  links: JsonObject,
  anchor: ResourceAnchor,
  operation: "add" | "upsert" | "remove",
  reverse = false,
) => {
  const { projectId } = resource;
  if (!validHostAnchor(anchor, projectId)) throw new Error("Invalid history project anchor");
  const host = hostEndpoint(projectId, anchor);
  const reference = hostReference(host);
  const direction = reverse ? "fromTarget" : "fromItem";

  const edge = (role: ResourceRole) =>
    reverse ? { source: host, target: { ...resource, role } } : { source: resource, target: { ...host, role } };
  const role = anchor.role ?? "context";
  const key = `${role}:${reference.target}`;
  const removed =
    operation === "add"
      ? []
      : clearDirections(links, reference.target, direction, operation === "upsert" ? key : undefined);
  const changes = removed.map(edge);
  if (operation === "remove") return changes;
  if (linkFlags(links[key])[direction] && !changes.length) return [];
  links[key] = { ...linkObject(links[key]), ...reference.details, target: host, [direction]: true };
  return [edge(role)];
};
