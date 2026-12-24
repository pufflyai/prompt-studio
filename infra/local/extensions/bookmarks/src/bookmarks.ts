import { projectCollectionItemId } from "@pstdio/sdk/data";
import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Bookmark = { id: string; title: string; url: string; read: boolean };

// The extension ID is "<publisher>.<name>" from package.json.
export const bookmarksChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.bookmarks", id: "changed" });

const kind = "bookmarks";
// Keep the address of bookmarks created by older releases.
const address = (storage: ExtensionStorageApi, id: string) =>
  projectCollectionItemId(storage.records.projectId, kind, id);

export async function saveBookmark(storage: ExtensionStorageApi, bookmark: Bookmark) {
  const id = address(storage, bookmark.id);
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    localGuards: [{ id, at: null }],
    edits: [{ kind, id, replace: { value: bookmark } }],
  });
  if (result.state === "refused") throw new Error("Could not save this bookmark.");
}

export async function allBookmarks(storage: ExtensionStorageApi) {
  const bookmarks: Bookmark[] = [];
  let after: string | undefined;
  do {
    const page = await storage.records.query({ kind, limit: 100, after });
    for (const row of page.rows) bookmarks.push(row.value.value as Bookmark);
    after = page.next ?? undefined;
  } while (after);
  return bookmarks;
}

export async function setRead(storage: ExtensionStorageApi, id: string, action: boolean | "toggle") {
  const row = await storage.records.get(address(storage, id));
  if (row?.kind !== kind) throw new Error(`Bookmark not found: ${id}`);
  const bookmark = row.value.value as Bookmark;
  const read = action === "toggle" ? !bookmark.read : action;
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    observed: row.at,
    conditional: true,
    edits: [{ kind, id: row.id, set: { "/value/read": read } }],
  });
  if (result.state === "refused") throw new Error("This bookmark changed. Refresh and try again.");
  return { ...bookmark, read };
}

export async function removeBookmarks(storage: ExtensionStorageApi, ids: string[]) {
  const keys = [...new Set(ids)].map((id) => address(storage, id));
  for (let start = 0; start < keys.length; start += 100) {
    const rows = await storage.records.getMany(keys.slice(start, start + 100));
    const edits = rows.flatMap((row) => (row?.kind === kind ? [{ kind, id: row.id, delete: true as const }] : []));
    if (!edits.length) continue;
    const result = await storage.records.commit({ operationId: crypto.randomUUID(), edits });
    if (result.state === "refused") throw new Error("Refresh the bookmark list and try again.");
  }
}
