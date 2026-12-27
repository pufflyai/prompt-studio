import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Bookmark = { id: string; title: string; url: string; read: boolean };

// The extension ID is "<publisher>.<name>" from package.json.
export const bookmarksChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.bookmarks", id: "changed" });

const keyPrefix = "bookmark:";

async function bookmarkRecords(storage: ExtensionStorageApi) {
  await storage.migrate(1, async (_, migration) => {
    await migration.moveCollection("bookmarks", { keyPrefix });
  });
  return storage.records;
}

export async function readBookmarks(storage: ExtensionStorageApi) {
  const records = await bookmarkRecords(storage);
  const bookmarks: Bookmark[] = [];
  for (const record of await records.list()) {
    const bookmark = record.value as Bookmark;
    if (bookmark?.id && record.recordId === records.id(keyPrefix + bookmark.id)) bookmarks.push(bookmark);
  }
  return bookmarks;
}

export async function createBookmark(storage: ExtensionStorageApi, input: { title: string; url: string }) {
  const records = await bookmarkRecords(storage);
  const bookmark: Bookmark = { id: storage.ids.create(), ...input, read: false };
  await records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId: records.id(keyPrefix + bookmark.id), replace: bookmark }],
  });
  return bookmark;
}

// Without a value for read, this switches between read and unread.
export async function setRead(storage: ExtensionStorageApi, id: string, read?: boolean) {
  const records = await bookmarkRecords(storage);
  const recordId = records.id(keyPrefix + id);
  const record = await records.read(recordId);
  if (!record.exists || record.deleted) throw new Error(`Bookmark not found: ${id}`);
  const bookmark = record.value as Bookmark;
  const updated = { ...bookmark, read: read ?? !bookmark.read };
  // The save is refused if someone changed or deleted the bookmark after this code read it.
  const saved = await records.commitIfCurrent({
    operationId: storage.ids.create(),
    edits: [{ recordId, set: { "/read": updated.read }, expectedRevision: record.revision }],
  });
  if (!saved) throw new Error("The bookmark changed at the same time. Try again.");
  return updated;
}

export async function removeBookmarks(storage: ExtensionStorageApi, ids: string[]) {
  // A save must change at least one record, and name each record once.
  if (ids.length === 0) return;
  const records = await bookmarkRecords(storage);
  await records.commit({
    operationId: storage.ids.create(),
    edits: [...new Set(ids)].map((id) => ({ recordId: records.id(keyPrefix + id), deleted: true })),
  });
}
