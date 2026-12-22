import { resourceAnchorSchema } from "pst-api-contracts";
import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { JsonObject, RecordState } from "pstdio-records";
import { recordId } from "../../records/identity";
import { coreReferenceTarget, localReferenceTarget } from "../../records/references";
import { linkObject } from "../links-state";
import { validHostAnchor } from "../links-types";
import { historyItemId } from "./identity";
import { hostReference } from "./relations-host";
import type { HistoryLinkSource } from "./relations-types";

export const historyAddress = (source: HistoryLinkSource) =>
  recordId("core", historyItemId(source.kind, source.deviceId, source.entityId));
export const historyDescriptor = (source: HistoryLinkSource) => ({
  kind: source.kind,
  entityId: source.entityId,
  deviceId: source.deviceId,
});
export const historySourceIn = (projectId: string, row: Pick<RecordState, "kind" | "id" | "val">) => {
  const kind = row.kind.slice("core/history-".length);
  if (row.kind !== "core/history-session" && row.kind !== "core/history-workspace") return undefined;
  const descriptor = linkObject(row.val.localSource) ?? row.val;
  if (
    typeof descriptor.entityId !== "string" ||
    !descriptor.entityId ||
    typeof descriptor.deviceId !== "string" ||
    !descriptor.deviceId ||
    (descriptor.kind !== undefined && descriptor.kind !== kind) ||
    (row.val.projectId !== undefined && row.val.projectId !== projectId)
  )
    throw new Error("History relation has invalid source metadata");
  const source = { projectId, kind, entityId: descriptor.entityId, deviceId: descriptor.deviceId } as HistoryLinkSource;
  if (row.id !== historyAddress(source)) throw new Error("History relation has a different source identity");
  return source;
};
export const historyLinksIn = (value: JsonObject) => linkObject(value.links) ?? {};
export const historyRoles = ["primary", "context", "source", "result"] as const;
export const historyRole = (role: string) => historyRoles.some((value) => value === role);
export const historyResource = (source: HistoryLinkSource, row?: RecordState) => {
  const snapshot = linkObject(row?.val.row);
  const label = snapshot?.title ?? snapshot?.name;
  const shorthand = snapshot?.workspace_shorthand;
  return {
    type: source.kind,
    id: source.entityId,
    projectId: source.projectId,
    extensionId: "pstdio",
    ...(typeof label === "string" && { label }),
    ...(typeof shorthand === "string" && { shorthand }),
  };
};
export const historyTarget = (projectId: string, key: string, value: unknown) => {
  const separator = key.indexOf(":");
  if (separator < 1 || !historyRole(key.slice(0, separator))) return undefined;
  const entry = linkObject(value as JsonObject);
  const parsed = resourceAnchorSchema.safeParse(entry?.target);
  if (!parsed.success) return undefined;
  const target = parsed.data;
  const address = key.slice(separator + 1);
  const marker = coreReferenceTarget(entry, address, "core");
  const deviceId = entry?.targetDeviceId;
  if (
    validHostAnchor(target, projectId) &&
    target.projectId === projectId &&
    !target.device &&
    deviceId === undefined &&
    address === hostReference(target).target &&
    (target.type === "project"
      ? marker?.kind === "project" && marker.ownerId === "core"
      : localReferenceTarget(entry, address, "core")?.type === target.type)
  )
    return { ...target, projectId, role: key.slice(0, separator) as ResourceAnchor["role"] };
  if (
    target.extensionId !== "pstdio" ||
    (target.type !== "session" && target.type !== "workspace") ||
    (target.projectId !== undefined && target.projectId !== projectId) ||
    typeof deviceId !== "string" ||
    !deviceId ||
    (target.device !== undefined && target.device.id !== deviceId) ||
    address !==
      historyAddress({ projectId, kind: target.type as HistoryLinkSource["kind"], entityId: target.id, deviceId }) ||
    marker?.ownerId !== "core" ||
    marker.kind !== `history-${target.type}` ||
    marker.id !== historyItemId(target.type, deviceId, target.id)
  )
    throw new Error("History relation has a different target identity");
  return { ...target, projectId, role: key.slice(0, separator) as ResourceAnchor["role"] };
};
