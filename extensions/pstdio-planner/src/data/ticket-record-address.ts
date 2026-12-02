import type { ExtensionStorageApi, StorageRecord } from "@pstdio/sdk/extensions";
import type { StoredTicketRecord } from "./ticket-tag-storage";

/** The deprecated collection tickets lived in until storage version 5 moved them to records. */
export const TICKETS_COLLECTION = "tickets";
/** Each ticket is the record `records.id(TICKET_KEY_PREFIX + ticketId)`. */
export const TICKET_KEY_PREFIX = "ticket:";
export const ticketRecordId = (storage: ExtensionStorageApi, id: string) =>
  storage.records.id(`${TICKET_KEY_PREFIX}${id}`);

export const liveRecord = (record: StorageRecord) => record.exists && !record.deleted;

export const isLegacyTicketAddress = (storage: ExtensionStorageApi, id: string, recordId: string) =>
  recordId !== ticketRecordId(storage, id);

const storedTicketAtAddress = (record: StorageRecord, legacy: boolean) =>
  liveRecord(record)
    ? ((legacy ? (record.value as { value: unknown }).value : record.value) as StoredTicketRecord)
    : undefined;

/** Read up to 100 tickets by record address, in request order. */
export const readTicketRows = async (
  storage: ExtensionStorageApi,
  rows: { recordId: string; fields: Record<string, unknown> }[],
) => {
  const records = await storage.records.readMany(rows.map((row) => row.recordId));
  const movedCandidates: { index: number; nativeId: string }[] = [];
  const tickets = records.map((record, index) => {
    const row = rows[index]!;
    const nativeId = ticketRecordId(storage, String(row.fields.id));
    const legacy = row.recordId !== nativeId;
    const ticket = storedTicketAtAddress(record, legacy);
    if (!ticket && legacy) movedCandidates.push({ index, nativeId });
    return ticket;
  });
  // An owner can move tickets after indexed selection but before the full-record read.
  if (movedCandidates.length) {
    const moved = await storage.records.readMany(movedCandidates.map(({ nativeId }) => nativeId));
    for (const [index, record] of moved.entries()) {
      tickets[movedCandidates[index]!.index] = storedTicketAtAddress(record, false);
    }
  }
  return tickets;
};
