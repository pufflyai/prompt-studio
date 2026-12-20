import { createHash } from "node:crypto";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import { nativeFieldLifetime, valueAt } from "pstdio-records";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { ownerKey, recordId } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import type { RecordsOwner, RecordsService } from "../records/types";

export const readRecordField = (handle: SpaceHandle, owner: RecordsOwner, id: string, path: string) => {
  const { projectId, ownerId } = owner;
  const itemId = recordId(ownerId, id);
  const row = handle.store.get(itemId);
  if (!row || row.vdeleted || !row.kind.startsWith(`${ownerId}/`)) return;
  if (!handle.store.schema[row.kind]?.text?.includes(path)) return;
  const content = valueAt(row.val, path);
  if (typeof content !== "string") return;
  const address = { projectId, spaceKey: ownerKey(owner), ownerId, itemId, kind: row.kind, path };
  const binding = { ...address, lifetime: nativeFieldLifetime(address) };
  // Pending edits can change the visible string without advancing the ordered revision.
  const revision = `${row.rev}:${createHash("sha256").update(content).digest("hex")}`;
  return { binding, content, revision };
};
export const resolveRecordField = async (
  records: RecordsService | undefined,
  owner: StorageOwner,
  address: { recordId: string; documentKey: string; field: string },
  loaded?: { content: string; versions: Record<string, string> },
) => {
  const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId) };
  const current = await records?.nativeField(scope, address.recordId, address.field);
  if (!current)
    throw new NativeDocumentSourceError(
      404,
      "native_document_source_unavailable",
      "The declared collaborative text field is unavailable",
    );
  const key = JSON.stringify([scope.projectId, scope.ownerId, address.recordId]);
  const observed = loaded?.versions[key];
  if (observed !== undefined && observed !== current.revision) throw new StorageRevisionChangedError();
  if (loaded && loaded.content !== current.content)
    throw new NativeDocumentSourceError(
      400,
      "native_document_source_invalid",
      "A text source must resolve its complete source bytes",
    );
  return {
    ...address,
    fileProjection: undefined,
    backingRecordId: address.recordId,
    sourceKey: address.documentKey,
    lifetime: current.binding.lifetime,
    generation: current.binding.lifetime,
    fileStorageVersions: { ...loaded?.versions, [key]: current.revision },
  };
};
