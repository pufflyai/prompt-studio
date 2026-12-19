import { createHash } from "node:crypto";
import { assetReferenceSchema, resourceActivityEntrySchema } from "pstdio-api-contracts";
import { type JsonObject, type ResourceRef, resourceKey } from "pstdio-api-contracts/extension-kernel";
import { canonicalJson, type Json } from "pstdio-sync-contracts";

export const activityJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonObject;
export const activityHash = (value: unknown) =>
  createHash("sha256")
    .update(canonicalJson(value as Json))
    .digest("hex");
export const activityEntryId = (id: string) => `activity:entry:${id}`;
export const activityAttachmentId = (id: string) => `activity:attachment:${id}`;
export const activityScope = (projectId: string, resource: ResourceRef) => {
  if (resource.projectId !== projectId || !resource.extensionId)
    throw new Error("Activity requires the complete resource identity.");
  return resourceKey(resource);
};
export const activityBodyAsset = (value: JsonObject) => {
  const field = value.bodyAsset;
  if (field === undefined) return undefined;
  if (!field || typeof field !== "object" || Array.isArray(field)) throw new Error("Invalid Activity body asset");
  return assetReferenceSchema.parse(field.$asset);
};
export const activityEntry = (value: JsonObject) => {
  if (value.type !== "entry") throw new Error("Activity entry not found on this resource.");
  return resourceActivityEntrySchema.parse(value);
};
export const activityAccepted = (outcome: { state: string }) => {
  if (outcome.state === "refused") throw new Error("Activity changed while saving; read it again and retry.");
};
