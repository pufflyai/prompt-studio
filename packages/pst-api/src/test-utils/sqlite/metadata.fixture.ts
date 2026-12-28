import { DEFAULT_STATUSES } from "planner/testing/records";
import type { openRecordStore } from "pst-db/test-fixtures";
import { collectionMoveMarkerId, initialRecordRevision, storageRecordId } from "pst-sync/records";
import type { Json } from "pst-sync-contracts";

import { blobId, blobMetadata } from "../../services/shared-files/blob-record";
export const ticketMarker = collectionMoveMarkerId("project", "p", "tickets");
export const summary = [
  "id",
  "title",
  "parentId",
  "archived",
  "statusId",
  "tags",
  "createdAt",
  "createdInstant",
  "blockedReason",
  "updatedAt",
  "dependsOn",
  "position",
];
export const projectedFields = new Set([...summary, "shorthand"]);
type Owner = ReturnType<typeof openRecordStore>;
const settings = new Map<string, Json>([
  ["__pstdio-planner:default-statuses-seeded", true],
  ["__pstdio-planner:default-tags-seeded", true],
  ["timeline.deadlines", { deadlines: [] }],
]);
const collections = ["ticket-statuses", "ticket-tags", "timeline.placements"];
export const statusAddress = (id: string) => storageRecordId(["project", "p", "collection", "ticket-statuses"], id);
export function metadataAddress(address: string, marker = false) {
  const [type, scope, area, name, id, ...rest] = JSON.parse(address);
  if (type !== "project" || scope !== "p" || rest.length) throw Error("Unknown Planner address");
  if (area === "kv" && id === undefined && settings.has(name)) return true;
  if (area === "collection" && collections.includes(name) && typeof id === "string" && id) return true;
  if (marker && area === "collection-moved" && collections.includes(name) && id === undefined) return true;
  return false;
}

export function validateMetadata(id: string, value: Json) {
  if (id.startsWith('["blob-file",')) {
    const fileId = JSON.parse(id)[1];
    if (typeof fileId !== "string" || !fileId || blobId(fileId) !== id) throw Error("Invalid file address");
    blobMetadata.parse(value);
    return true;
  }
  if (id === ticketMarker) {
    if (!value || typeof value !== "object" || Array.isArray(value) || value.keyPrefix !== "ticket:")
      throw Error("Unexpected ticket migration");
    return true;
  }
  if (!metadataAddress(id)) return false;
  const address = JSON.parse(id);
  if (address[2] === "collection") {
    const item = (value as { value?: { id?: string; ticketId?: string; deadlineId?: Json } } | null)?.value;
    if (address[3] === "timeline.placements") {
      if (!item || item.ticketId !== address[4] || (item.deadlineId !== null && typeof item.deadlineId !== "string"))
        throw Error("Invalid placement");
    } else if (item?.id !== address[4]) throw Error("Mismatched definition");
  }
  return true;
}

export async function seedMetadata(db: Owner, instance: string, tags: { id: string; sortOrder: number }[] = []) {
  const scope = { extension_instance_id: instance, scope_type: "project", scope_id: "p" };
  const storage = db.legacy({ check: () => {}, validate: checkMetadata, write: (run) => run() });
  for (const [key, value_json] of settings) await storage.setKv({ ...scope, key, value_json });
  for (const tag of tags)
    await storage.setCollectionItem({
      ...scope,
      collection: "ticket-tags",
      item_id: tag.id,
      value_json: tag,
      sort_order: tag.sortOrder,
    });
  for (const status of DEFAULT_STATUSES)
    await storage.setCollectionItem({
      ...scope,
      collection: "ticket-statuses",
      item_id: status.id,
      value_json: status,
      sort_order: status.sortOrder,
    });
}

export function checkMetadata(id: string) {
  if (!metadataAddress(id, true)) throw Error("Unsupported Planner metadata");
}

// Generated never-joined projects have no managed policy or published packages.
// Still go through the normal SDK publication check before a mutation.
export const unpublished = (check: () => void) => ({
  records: {
    read: async (recordId: string) => {
      check();
      return {
        recordId,
        exists: false,
        deleted: false,
        value: null,
        asset: null,
        shared: null,
        revision: initialRecordRevision(),
      };
    },
  },
});
