import { resourceAnchorSchema } from "pst-api-contracts";
import type { ResourceRef, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { Json, RefRow } from "pstdio-records";
import { localId } from "../records/identity";
import { localReferenceTarget } from "../records/references";
import type { SpaceHandle } from "../records/service";
import { itemLinks, linkedAddress, linkFlags, linkObject } from "./links-state";
import type { LocalResource } from "./links-types";

export const resourceAddress = (handle: SpaceHandle, ref: LocalResource) => {
  if (ref.extensionId === "core") throw new Error("Internal records are not public resources");
  if (ref.extensionId !== "pstdio") return linkedAddress(handle.store, ref);
  if (!["workspace", "session", "file", "project", "extension-upgrade-review"].includes(ref.type))
    throw new Error("Unknown host resource");
  return `${ref.type}:${ref.id}`;
};
export const resourceKey = (ref: ResourceRef) => JSON.stringify([ref.extensionId, ref.type, ref.id]);
export interface ResourceEdge {
  source: LocalResource;
  target: LocalResource & { role: ResourceRole };
}
const presentation = (
  handle: SpaceHandle,
  projectId: string,
  row: { kind: string; id: string },
  value: Json | undefined,
) => {
  const [extensionId, type] = row.kind.split("/");
  if (!extensionId || !type || extensionId === "core") return;
  // A resource may use a different public kind or a migrated, scoped ID.
  // Presentation in a refs field never grants authority over another address.
  const parsed = resourceAnchorSchema.safeParse(value);
  if (
    parsed.success &&
    parsed.data.extensionId === extensionId &&
    (!parsed.data.projectId || parsed.data.projectId === projectId) &&
    linkedAddress(handle.store, parsed.data) === row.id
  ) {
    const { role: _role, device: _device, ...ref } = parsed.data;
    return { ...ref, extensionId, projectId };
  }
  return { projectId, extensionId, type, id: localId(extensionId, row.id) };
};

export const logicalEdges = (handle: SpaceHandle, projectId: string, ref: RefRow, role: ResourceRole) => {
  const row = handle.store.referenceItem(ref.src);
  if (!row || row.kind.startsWith("core/")) return [];
  const value = itemLinks(handle, row).links[`${role}:${ref.dst}`];
  if (!value) return [];
  const details = linkObject(value);
  const item = presentation(handle, projectId, row, details?.item);
  if (!item) return [];
  const local = localReferenceTarget(value, ref.dst);
  const other = local ? undefined : handle.store.referenceItem(ref.dst);
  const target = local
    ? { ...local, extensionId: "pstdio", projectId }
    : other && presentation(handle, projectId, other, details?.target);
  if (!target) return [];
  const flags = linkFlags(value);
  const edges: ResourceEdge[] = [];
  if (flags.fromItem) edges.push({ source: item, target: { ...target, role } });
  if (local && flags.fromTarget) edges.push({ source: target, target: { ...item, role } });
  return edges;
};

export const roles: ResourceRole[] = ["context", "primary", "result", "source"];
export function* sharedEdges(handle: SpaceHandle, resource: LocalResource, role?: ResourceRole) {
  const id = resourceAddress(handle, resource);
  for (const dir of ["in", "out"] as const) {
    for (const selected of role ? [role] : roles) {
      let after: [string, string, string] | undefined;
      do {
        const page = handle.store.referencePage({ id, dir, role: selected, limit: 100, after });
        for (const ref of page.rows) yield* logicalEdges(handle, resource.projectId, ref, selected);
        after = page.next ?? undefined;
      } while (after);
    }
  }
}
