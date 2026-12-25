/** Stable owner-relative ID for a project key retained by the SQLite importer. */
export const projectRecordId = (projectId: string, key: string) => JSON.stringify(["project", projectId, "kv", key]);

/** Stable ID for an unmoved collection item. Moved items use projectRecordId with the destination key. */
export const projectCollectionItemId = (projectId: string, collection: string, itemId: string) =>
  JSON.stringify(["project", projectId, "collection", collection, itemId]);
