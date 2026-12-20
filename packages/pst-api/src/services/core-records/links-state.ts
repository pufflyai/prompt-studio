import { resourceAnchorSchema } from "pst-api-contracts";
import type { ResourceAnchor, ResourceRef, ResourceRole } from "pst-api-contracts/extension-kernel";
import type { Json, JsonObject, RecordState } from "pstdio-records";
import { joinPath, splitPath, valueAt } from "pstdio-records";
import { localId, recordId } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import { numberId, numberRecordId, parseNumber } from "./resource-numbers/model";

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
export const itemLinks = (handle: SpaceHandle, row: Pick<RecordState, "kind" | "val">) => {
  const field = handle.store.schema[row.kind]?.refs;
  return { field, links: field ? (linkObject(valueAt(row.val, field)) ?? {}) : {} };
};
export const linkPointer = (field: string, key: string) =>
  joinPath(...(field.startsWith("/") ? splitPath(field) : field.split(".")), key);
export const linkedAddress = (store: SpaceHandle["store"], anchor: ResourceRef) => {
  const owner = anchor.extensionId;
  if (!owner) throw new Error("Item anchors require their canonical extension owner");
  const direct = recordId(owner, anchor.id);
  const number = store.get(recordId("core", numberId(owner, anchor.type, anchor.id)));
  if (!number || number.vdeleted) return direct;
  const claim = parseNumber(number.val);
  if (claim.extensionId !== owner || claim.resourceId !== anchor.id || claim.resourceKind !== anchor.type)
    throw new Error("Invalid link resource number");
  const mapped = recordId(owner, numberRecordId(claim));
  if (mapped !== direct && store.get(direct)) throw new Error("Ambiguous linked item");
  return mapped;
};
export const linkedItem = (handle: SpaceHandle, projectId: string, anchor: ResourceRef, required = false) => {
  if (anchor.projectId && anchor.projectId !== projectId) throw new Error("Resource belongs to another project");
  const row = handle.store.get(linkedAddress(handle.store, anchor));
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
