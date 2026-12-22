import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { StoredTicketFile } from "./types";

// File bodies live in ticket-scoped blobs, like image attachments. The ticket record keeps only
// the blob id, so a large file never grows the record or the history of every later ticket edit.
export const ticketFileGroup = (ticketId: string) => ({ type: "resource", id: ticketId });

export const readTicketFileContent = async (storage: ExtensionStorageApi, file: StoredTicketFile) =>
  new TextDecoder().decode(await storage.files.getBytes(file.blobId));

/** Stores a new body and returns its blob id. changeTicketFiles deletes the replaced blob. */
export const storeTicketFileContent = async (
  storage: ExtensionStorageApi,
  ticketId: string,
  name: string,
  content: string,
) => (await storage.files.put({ name, data: new TextEncoder().encode(content) }, ticketFileGroup(ticketId))).id;

export const updateTicketFileContent = async (
  storage: ExtensionStorageApi,
  file: StoredTicketFile,
  name: string,
  content?: string,
) => {
  const blobs = storage.files;
  const data = content === undefined ? await blobs.getBytes(file.blobId) : new TextEncoder().encode(content);
  return (await blobs.update(file.blobId, { name, data })).id;
};

// A ticket can link to project uploads. Only delete files in its own group.
export const deleteTicketScopedBlobs = async (storage: ExtensionStorageApi, ticketId: string, ids?: string[]) => {
  if (ids?.length === 0) return;
  const selected = ids && new Set(ids);
  for (const blob of await storage.files.list(ticketFileGroup(ticketId))) {
    if (!selected || selected.has(blob.id)) await storage.files.delete(blob.id);
  }
};

export const deleteTicketBlobs = (storage: ExtensionStorageApi, ticketId: string) =>
  deleteTicketScopedBlobs(storage, ticketId);
