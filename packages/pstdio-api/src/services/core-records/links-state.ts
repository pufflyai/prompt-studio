import { resourceAnchorSchema } from "pstdio-api-contracts";
import type { ResourceAnchor, ResourceRef, ResourceRole } from "pstdio-api-contracts/extension-kernel";
import type { Json, JsonObject, RecordState } from "pstdio-records";
import { joinPath, splitPath, valueAt } from "pstdio-records";
import { localId, recordId } from "../records/identity";
import type { SpaceHandle } from "../records/service";

export const linkObject = (value: Json | undefined) =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : undefined;
export const linkFlags = (value: Json | undefined) => {
  const details = linkObject(value);
  return {
    fromItem:
      !!value && (!details || (!("fromTarget" in details) && !("fromItem" in details)) || details.fromItem === true),
    fromTarget: details?.fromTarget === true,
  };
};
export const itemLinks = (handle: SpaceHandle, row: RecordState) => {
  const field = handle.store.schema[row.kind]?.refs;
  return { field, links: field ? (linkObject(valueAt(row.val, field)) ?? {}) : {} };
};
export const linkPointer = (field: string, key: string) =>
  joinPath(...(field.startsWith("/") ? splitPath(field) : field.split(".")), key);
export const linkedItem = (handle: SpaceHandle, projectId: string, anchor: ResourceRef, required = false) => {
  if (anchor.projectId && anchor.projectId !== projectId) throw new Error("Resource belongs to another project");
  if (!anchor.extensionId) throw new Error("Item anchors require their canonical extension owner");
  const row = handle.store.get(recordId(anchor.extensionId, anchor.id));
  if (!row || row.vdeleted) {
    if (required) throw new Error("Linked item not found");
    return undefined;
  }
  return row;
};
export const itemAnchor = (
  projectId: string,
  row: RecordState,
  role: string,
  value: Json | undefined,
): ResourceAnchor => {
  const parsed = resourceAnchorSchema.safeParse(linkObject(value)?.item);
  const owner = row.kind.slice(0, row.kind.indexOf("/"));
  const resource = parsed.success
    ? parsed.data
    : { type: row.kind.slice(owner.length + 1), id: localId(owner, row.id), extensionId: owner };
  return { ...resource, projectId, role: role as ResourceRole };
};
export const anchorKey = (anchor: ResourceAnchor) => {
  const identity: unknown[] = [anchor.extensionId, anchor.type, anchor.id, anchor.role];
  if (
    (!anchor.extensionId || anchor.extensionId === "pstdio") &&
    (anchor.type === "session" || anchor.type === "workspace") &&
    anchor.device
  )
    identity.push(anchor.device.ownerId, anchor.device.id);
  return JSON.stringify(identity);
};
