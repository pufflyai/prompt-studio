import type { ExtensionStorageApi, JsonObject, RecordEdit, RecordView } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "./migrate-storage";
import { storedTicketAtAddress, TICKETS_COLLECTION, ticketAddresses } from "./ticket-record-address";
import { selectionEdit } from "./ticket-selection-edit";
import { readTicketTags, type StoredTicketRecord, writeTicketTags } from "./ticket-tag-storage";
import type { StoredTicket } from "./types";

export { TICKET_KEY_PREFIX, TICKETS_COLLECTION, ticketRecordId } from "./ticket-record-address";

const liveTickets = async (storage: ExtensionStorageApi, id: string) => {
  await migratePlannerStorage({ storage });
  const addresses = ticketAddresses(storage, id);
  const rows = await storage.records.getMany(addresses);
  return rows.flatMap((record, index) => {
    if (!record || record.kind !== (index === 0 ? TICKETS_COLLECTION : "ticket")) return [];
    const stored = storedTicketAtAddress(record, id);
    if (!stored) return [];
    return [{ record, stored }];
  });
};

const deletions = async (storage: ExtensionStorageApi, id: string) =>
  Promise.all(ticketAddresses(storage, id).map((address) => storage.records.deletion(address)));

export const ticketDeletionState = async (storage: ExtensionStorageApi, id: string) => {
  const states = await deletions(storage, id);
  if (states.includes("pending")) return "pending";
  if (states.includes("deleted") && !(await liveTickets(storage, id)).length) return "deleted";
};
export const isDeletedTicket = async (storage: ExtensionStorageApi, id: string, _legacyRecordId?: string) =>
  (await ticketDeletionState(storage, id)) === "deleted";

export const ticketValue = (ticket: StoredTicket, previous?: StoredTicketRecord) =>
  JSON.parse(JSON.stringify(writeTicketTags(ticketRecord(ticket), previous))) as JsonObject;

type Observation = { record: RecordView; stored: StoredTicketRecord };
export const ticketRecords = (storage: ExtensionStorageApi) => {
  const { records } = storage;
  const read = async (id: string) => {
    const current = (await liveTickets(storage, id))[0];
    if (!current) return undefined;
    const { record, stored } = current;
    const legacy = record.kind === TICKETS_COLLECTION;
    return {
      ...current,
      value: readTicketTags(stored),
      recordId: record.id,
      field: legacy ? "/value/content" : "/content",
      legacy,
    };
  };
  const write = async (id: string, next: StoredTicket, previous?: Observation) => {
    if (next.id !== id) throw new Error("Ticket identity changed");
    const record = previous?.record;
    const value = ticketValue(next, previous?.stored);
    // Anchor links are owned by the host. A full edit must retain the observed map.
    const links = record?.value.links;
    const replace =
      record?.kind === TICKETS_COLLECTION
        ? { ...record.value, value }
        : { ...value, ...(links !== undefined && { links }) };
    // A missing address has no row token. Observe before checking for competing creates.
    const at = record?.at ?? (await records.query({ kind: "ticket", where: { id }, limit: 1 })).at;
    if (!record && ((await read(id)) || (await deletions(storage, id)).some(Boolean))) return false;
    const selection = previous && selectionEdit(previous.record, previous.stored, value);
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: !selection,
      observed: at,
      edits: [selection ?? { kind: record?.kind ?? "ticket", id: record?.id ?? id, replace }],
    });
    return result.state !== "refused";
  };
  const put = async (id: string, next: StoredTicket, requireLive = false) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await read(id);
      if (!current && requireLive) throw new Error(`Item not found: ${id}`);
      if (await write(id, next, current)) return;
      requireLive ||= !!current;
    }
    throw new Error(`Ticket ${id} kept changing while saving`);
  };
  const remove = async (id: string, beforeCommit?: (recordId: string) => Promise<RecordEdit> | Promise<void>) => {
    let active = await liveTickets(storage, id);
    const cleanup = active.length ? await beforeCommit?.(active[0]!.record.id) : undefined;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!active.length) return isDeletedTicket(storage, id);
      const result = await records.commit({
        operationId: records.ids.create(),
        conditional: true,
        observed: active[0]!.record.at,
        edits: [
          ...active.map(({ record }) => ({ id: record.id, kind: record.kind, delete: true as const })),
          ...(cleanup ? [cleanup] : []),
        ],
      });
      if (result.state !== "refused") return true;
      active = await liveTickets(storage, id);
    }
    throw new Error(`Ticket ${id} kept changing while deleting`);
  };
  return {
    read,
    get: async (id: string) => (await read(id))?.value,
    put,
    update: (id: string, next: StoredTicket) => put(id, next, true),
    updateIfUnchanged: (id: string, previous: Observation, next: StoredTicket) => write(id, next, previous),
    createIfAbsent: (id: string, next: StoredTicket) => write(id, next),
    delete: remove,
  };
};

// Reads add the number fields from core, so saves drop them. Commands return flat `tagIds`;
// records store `tags`.
export const ticketRecord = (ticket: StoredTicket) => {
  const {
    shorthand: _shorthand,
    aliases: _aliases,
    links: _links,
    tagIds: _tagIds,
    ...record
  } = ticket as StoredTicket & {
    shorthand?: string;
    aliases?: string[];
    links?: unknown;
    tagIds?: string[];
  };
  return record;
};

// Recompute the intended fields if a received edit wins between observation and save.
export const changeTicketRecord = async (
  storage: ExtensionStorageApi,
  id: string,
  change: (current: StoredTicket) => StoredTicket | Promise<StoredTicket>,
) => {
  const records = ticketRecords(storage);
  // Revision conflicts retry; a refusal that keeps repeating, such as an oversized edit, ends.
  for (let attempt = 0; ; attempt++) {
    if (attempt === 20) throw new Error(`Ticket ${id} could not be saved: the save was refused repeatedly`);
    const observed = await records.read(id);
    if (!observed) return undefined;
    const next = await change(observed.value);
    if (next === observed.value) return next;
    if (await records.updateIfUnchanged(id, observed, next)) return next;
  }
};
