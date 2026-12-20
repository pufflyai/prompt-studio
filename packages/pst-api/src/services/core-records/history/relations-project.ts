import type { ResourceAnchor, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { JsonObject } from "pstdio-records";
import { coreItemReference } from "../../records/references";
import { linkFlags, linkObject } from "../links-state";
import type { LocalResource } from "../links-types";

export const projectReference = coreItemReference("core", "project", "project");
export const projectEndpoint = (projectId: string) => ({
  projectId,
  extensionId: "pstdio",
  type: "project",
  id: projectId,
});

const clearDirections = (links: JsonObject, direction: "fromTarget" | "fromItem", preserve?: string) => {
  const opposite = direction === "fromTarget" ? "fromItem" : "fromTarget";
  const removed: ResourceRole[] = [];
  for (const [old, value] of Object.entries(links)) {
    if (old === preserve || old.slice(old.indexOf(":") + 1) !== projectReference.target || !linkFlags(value)[direction])
      continue;
    if (linkFlags(value)[opposite]) delete linkObject(value)![direction];
    else delete links[old];
    removed.push(old.slice(0, old.indexOf(":")) as ResourceRole);
  }
  return removed;
};
// The project is an address only. Both directions live on the private history
// item so the shared project never discloses a member's sessions or workspaces.
export const changeProjectAnchor = (
  resource: LocalResource,
  links: JsonObject,
  anchor: ResourceAnchor,
  operation: "add" | "upsert" | "remove",
  reverse = false,
) => {
  const { projectId } = resource;
  if (anchor.id !== projectId || anchor.device) throw new Error("Invalid history project anchor");
  const project = projectEndpoint(projectId);
  const direction = reverse ? "fromTarget" : "fromItem";

  const edge = (role: ResourceRole) =>
    reverse ? { source: project, target: { ...resource, role } } : { source: resource, target: { ...project, role } };
  const role = anchor.role ?? "context";
  const key = `${role}:${projectReference.target}`;
  const removed =
    operation === "add" ? [] : clearDirections(links, direction, operation === "upsert" ? key : undefined);
  const changes = removed.map(edge);
  if (operation === "remove") return changes;
  if (linkFlags(links[key])[direction] && !changes.length) return [];
  links[key] = { ...linkObject(links[key]), ...projectReference.details, target: project, [direction]: true };
  return [edge(role)];
};
