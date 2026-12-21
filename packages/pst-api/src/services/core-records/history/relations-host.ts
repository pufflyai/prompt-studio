import type { ResourceAnchor, ResourceRef, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { JsonObject } from "pstdio-records";
import { coreItemReference } from "../../records/references";
import { linkFlags, linkObject } from "../links-state";
import { isPrivateHostAnchor, type LocalResource, projectAnchorOwner, validHostAnchor } from "../links-types";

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

// Keep the stored identity explicit for indexed and reverse queries. Local
// workspace and session responses preserve the caller's shorter project ref.
export const hostAnchorDetails = (projectId: string, anchor: ResourceAnchor) => {
  const { role: _role, ...ref } = anchor;
  return {
    target: JSON.parse(JSON.stringify({ ...ref, ...hostEndpoint(projectId, anchor) })) as JsonObject,
    ...(anchor.extensionId === undefined && { implicitOwner: true }),
    ...(anchor.projectId === undefined && { implicitProject: true }),
  };
};

const clearDirections = (
  links: JsonObject,
  address: string,
  direction: "fromTarget" | "fromItem",
  host: ReturnType<typeof hostEndpoint>,
  preserve?: string,
) => {
  const opposite = direction === "fromTarget" ? "fromItem" : "fromTarget";
  const removed: ResourceRole[] = [];
  for (const [old, value] of Object.entries(links)) {
    if (old === preserve || old.slice(old.indexOf(":") + 1) !== address || !linkFlags(value)[direction]) continue;
    if (linkFlags(value)[opposite]) {
      const entry = linkObject(value)!;
      delete entry[direction];
      if (direction === "fromItem") {
        entry.target = host;
        delete entry.implicitOwner;
        delete entry.implicitProject;
      }
    } else delete links[old];
    removed.push(old.slice(0, old.indexOf(":")) as ResourceRole);
  }
  return removed;
};
// Both directions stay in private history to keep member activity out of shared project metadata.
export const changeHostAnchor = (
  resource: LocalResource,
  links: JsonObject,
  anchor: ResourceAnchor,
  operation: "add" | "upsert" | "remove",
  reverse = false,
) => {
  const { projectId } = resource;
  if (!validHostAnchor(projectAnchorOwner(anchor), projectId)) throw new Error("Invalid history project anchor");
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
      : clearDirections(links, reference.target, direction, host, operation === "upsert" ? key : undefined);
  const changes = removed.map(edge);
  if (operation === "remove") return changes;
  if (linkFlags(links[key])[direction] && !changes.length) return [];
  // Both directions share a canonical address. A reverse write must not
  // replace the outgoing anchor's display fields with the host address.
  const prior = linkObject(links[key]);
  const target = reverse ? { target: prior?.target ?? host } : hostAnchorDetails(projectId, anchor);
  links[key] = { ...prior, ...reference.details, ...target, [direction]: true };
  return [edge(role)];
};
