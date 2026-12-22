import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, RecordView } from "@pstdio/sdk/extensions";
import type { StoredTicketRecord } from "./ticket-tag-storage";

export const TICKETS_COLLECTION = "tickets";
export const TICKET_KEY_PREFIX = "ticket:";

// Allocations use the core resource ID. Imported records retain their original
// address so native editors, links and edits on another device still agree.
export const ticketRecordId = (_storage: ExtensionStorageApi, id: string) => id;
export const ticketAddresses = (storage: ExtensionStorageApi, id: string) => [
  projectCollectionItemId(storage.records.projectId, TICKETS_COLLECTION, id),
  projectRecordId(storage.records.projectId, TICKET_KEY_PREFIX + id),
  id,
];

export const isLegacyTicketAddress = (storage: ExtensionStorageApi, id: string, recordId: string) =>
  recordId === projectCollectionItemId(storage.records.projectId, TICKETS_COLLECTION, id);

export const storedTicketAtAddress = (record: RecordView | undefined, id: string) => {
  if (!record || (record.kind !== "ticket" && record.kind !== TICKETS_COLLECTION)) return undefined;
  const body = record.kind === TICKETS_COLLECTION ? record.value.value : record.value;
  if (!body || typeof body !== "object" || Array.isArray(body) || body.id !== id) return undefined;
  const { links: _links, ...stored } = body;
  return stored as unknown as StoredTicketRecord;
};

export const readTicketRows = async (
  storage: ExtensionStorageApi,
  rows: { recordId: string; fields: Record<string, unknown> }[],
) => {
  const records = await storage.records.getMany(rows.map((row) => row.recordId));
  return records.map((record, i) => storedTicketAtAddress(record, String(rows[i]!.fields.id)));
};
