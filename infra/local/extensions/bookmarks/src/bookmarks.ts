import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Bookmark = { id: string; title: string; url: string; read: boolean };

// The extension ID is "<publisher>.<name>" from package.json.
export const bookmarksChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.bookmarks", id: "changed" });

export async function readBookmarks(storage: ExtensionStorageApi) {
  const records = await storage.records.list();
  return records.map((record) => record.value as Bookmark);
}

export async function createBookmark(storage: ExtensionStorageApi, input: { title: string; url: string }) {
  const bookmark: Bookmark = { id: storage.ids.create(), ...input, read: false };
  await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId: storage.records.id(bookmark.id), replace: bookmark }],
  });
  return bookmark;
}

// Without a value for read, this switches between read and unread.
export async function setRead(storage: ExtensionStorageApi, id: string, read?: boolean) {
  const recordId = storage.records.id(id);
  const record = await storage.records.read(recordId);
  if (!record.exists || record.deleted) throw new Error(`Bookmark not found: ${id}`);
  const bookmark = record.value as Bookmark;
  const updated = { ...bookmark, read: read ?? !bookmark.read };
  // The save is refused if someone changed or deleted the bookmark after this code read it.
  const saved = await storage.records.commitIfCurrent({
    operationId: storage.ids.create(),
    edits: [{ recordId, set: { "/read": updated.read }, expectedRevision: record.revision }],
  });
  if (!saved) throw new Error("The bookmark changed at the same time. Try again.");
  return updated;
}

export async function removeBookmarks(storage: ExtensionStorageApi, ids: string[]) {
  // A save must change at least one record, and name each record once.
  if (ids.length === 0) return;
  await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [...new Set(ids)].map((id) => ({ recordId: storage.records.id(id), deleted: true })),
  });
}
