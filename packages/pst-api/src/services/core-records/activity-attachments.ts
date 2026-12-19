import { createHash } from "node:crypto";
import { activityAttachmentSchema, assetReferenceSchema } from "pstdio-api-contracts";
import type { ExtensionAssetsApi, Records, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { ActivityAttachmentInput, ActivityInput } from "./activity-types";
import { activityAccepted, activityAttachmentId, activityHash, activityJson, activityScope } from "./activity-values";

export const readActivityAttachmentMetadata = async (records: Records, id: string, scope: string) => {
  const row = await records.get(activityAttachmentId(id));
  if (row?.value.type !== "attachment" || row.value.scope !== scope || !row.value.asset)
    throw new Error("Attachment not found on this resource.");
  const attachment = activityAttachmentSchema.parse(row.value.attachment);
  const value = row.value.asset;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Activity attachment asset");
  const asset = assetReferenceSchema.parse(value.$asset);
  if (attachment.id !== id || asset.sha256 !== attachment.sha256 || asset.byteLength !== attachment.size)
    throw new Error("Activity attachment integrity mismatch.");
  return { attachment, asset };
};

export const createActivityAttachments = (input: ActivityInput, records: Records, assets: ExtensionAssetsApi) => {
  const attach = async (resource: ResourceRef, file: ActivityAttachmentInput) => {
    const scope = activityScope(input.projectId, resource);
    if (!file.name.trim() || !file.mimeType) throw new Error("Attachment requires a name and media type.");
    const sha256 = createHash("sha256").update(file.data).digest("hex");
    const id = activityHash([scope, file.key ?? crypto.randomUUID(), file.name, file.mimeType, sha256]);
    const receiptId = file.key ? `activity:attachment-key:${activityHash([scope, file.key])}` : undefined;
    const blob = new Blob([new Uint8Array(file.data)], { type: file.mimeType });
    const asset = await assets.stage({ operationId: `activity:attachment:${id}`, source: blob });
    const attachment = activityAttachmentSchema.parse({
      id,
      name: file.name,
      mimeType: file.mimeType,
      size: blob.size,
      sha256,
    });
    return input.serial(`activity:attachment:${scope}`, async () => {
      const receipt = receiptId && (await records.get(receiptId));
      if (receipt && receipt.value.id !== id) throw new Error("Attachment key was reused with changed content.");
      const current = await records.get(activityAttachmentId(id));
      if (current) {
        const previous = await readActivityAttachmentMetadata(records, id, scope);
        if (
          previous.attachment.sha256 !== sha256 ||
          previous.attachment.name !== file.name ||
          previous.attachment.mimeType !== file.mimeType
        )
          throw new Error("Activity attachment identity mismatch.");
        return previous.attachment;
      }
      activityAccepted(
        await records.commit({
          operationId: `activity:attachment:${id}`,
          edits: [
            {
              id: activityAttachmentId(id),
              kind: "activity",
              replace: activityJson({ type: "attachment", scope, attachment, asset: { $asset: asset } }),
            },
            ...(receiptId
              ? [{ id: receiptId, kind: "activity", replace: activityJson({ type: "attachment-key", scope, id }) }]
              : []),
          ],
        }),
      );
      return attachment;
    });
  };
  const readAttachment = async (resource: ResourceRef, id: string) => {
    const scope = activityScope(input.projectId, resource);
    const { attachment, asset } = await readActivityAttachmentMetadata(records, id, scope);
    const data = new Uint8Array(await new Response(await assets.read(asset)).arrayBuffer());
    return { attachment, data };
  };
  return { attach, readAttachment };
};
