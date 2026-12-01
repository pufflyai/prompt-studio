import type { ExtensionStorageApi, StorageRecord } from "@pstdio/sdk/extensions";

export { TICKET_KEY_PREFIX, TICKETS_COLLECTION, ticketRecordId } from "./ticket-record-address";

import { migratePlannerStorage } from "./migrate-storage";
import { preparePlannerIndexes } from "./storage-indexes";
import { liveRecord, ticketRecordId } from "./ticket-record-address";
import { readTicketTags, type StoredTicketRecord, writeTicketTags } from "./ticket-tag-storage";
import type { StoredTicket } from "./types";

const live = liveRecord;
// Like the collection writes before, saved JSON drops undefined fields.
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as never;

// One attempt: a live ticket saves only while unchanged; a missing or deleted one is created on the
// condition that it is still missing. False means another write won and the caller reads again.
const saveOnce = async (
  storage: ExtensionStorageApi,
  id: string,
  value: StoredTicket,
  record: StorageRecord,
  stored: StoredTicketRecord | undefined,
) => {
  const recordId = ticketRecordId(storage, id);
  const replace = json(writeTicketTags(value, stored));
  if (stored) {
    const saved = await storage.records.commitIfCurrent({
      operationId: storage.ids.create(),
      edits: [{ recordId, expectedRevision: record.revision, replace }],
    });
    return !!saved && saved.state !== "refused";
  }
  const created = await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId, expectedRevision: record.revision, replace, ...(record.deleted ? { deleted: false } : {}) }],
  });
  return created.state !== "refused";
};

export const ticketRecords = (storage: ExtensionStorageApi) => {
  // Reads must not see the records before an older project's tickets have moved into them.
  const observe = async (id: string) => {
    await migratePlannerStorage({ storage });
    const record = await storage.records.read(ticketRecordId(storage, id));
    return { record, stored: live(record) ? (record.value as unknown as StoredTicketRecord) : undefined };
  };
  // Like the collection writes before, a save keeps the observed lifetime: a ticket another
  // device deleted is not brought back, and a stale read is read again before saving.
  const save = async (id: string, value: StoredTicket, requireLive: boolean) => {
    if (await useCollection(id)) {
      const legacy = collection();
      const stored = await legacy.get(id);
      const next = writeTicketTags(value, stored);
      return requireLive ? legacy.update(id, next) : legacy.put(id, next);
    }
    let seenLive = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { record, stored } = await observe(id);
      if (requireLive && !stored) throw new Error(`Item not found: ${id}`);
      // Deleted while this save retried: the delete wins, as it did for the collection before.
      if (seenLive && !stored) return;
      seenLive ||= !!stored;
      if (await saveOnce(storage, id, value, record, stored)) return;
    }
    throw new Error(`Ticket ${id} kept changing while saving`);
  };
  const collection = () => storage.collection<StoredTicketRecord>("tickets");
  const useCollection = async (id: string) => {
    await migratePlannerStorage({ storage });
    const native = await storage.records.read(ticketRecordId(storage, id));
    if (!live(native)) {
      // A new ticket on the migration owner belongs in records. An override still uses the
      // collection, which follows the owner's marker when it arrives. Neither needs a board scan.
      return !!(await collection().read(id)) || !(await storage.canMigrate());
    }
    // A native ticket can predate the owner's move marker. Only a live collection item, or the
    // marker redirecting the same item, can resolve this ID through the collection API.
    return (await preparePlannerIndexes(storage)) && !!(await collection().read(id));
  };
  const deleteLegacy = async (id: string, beforeCommit?: () => Promise<void>) => {
    const legacy = collection();
    const observed = await legacy.get(id);
    if (!observed) return false;
    await beforeCommit?.();
    return legacy.deleteIfValue(id, observed);
  };
  return {
    get: async (id: string) => {
      if (await useCollection(id)) {
        const row = await collection().get(id);
        return row && readTicketTags(row);
      }
      const { stored } = await observe(id);
      return stored && readTicketTags(stored);
    },
    read: async (id: string) => {
      if (await useCollection(id)) {
        const row = await collection().read(id);
        return row && { revision: row.revision, stored: row.value, value: readTicketTags(row.value) };
      }
      const { record, stored } = await observe(id);
      return stored && { revision: record.revision, stored, value: readTicketTags(stored) };
    },
    put: (id: string, value: StoredTicket) => save(id, value, false),
    update: (id: string, value: StoredTicket) => save(id, value, true),
    /** Saves only while the ticket still has the revision `read` returned; false for changed or deleted tickets. */
    updateIfUnchanged: async (id: string, revision: string, value: StoredTicket, stored?: StoredTicketRecord) => {
      if (await useCollection(id))
        return collection().updateIfUnchanged(
          id,
          revision,
          writeTicketTags(value, stored ?? (await collection().get(id))),
        );
      const current = stored ?? (await observe(id)).stored;
      const saved = await storage.records.commitIfCurrent({
        operationId: storage.ids.create(),
        edits: [
          {
            recordId: ticketRecordId(storage, id),
            expectedRevision: revision,
            replace: json(writeTicketTags(value, current)),
          },
        ],
      });
      return saved !== null && saved.state !== "refused";
    },
    /** Creates the ticket unless a live one exists; relay order refuses a concurrent create of the same ID. */
    createIfAbsent: async (id: string, value: StoredTicket) => {
      if (await useCollection(id)) return collection().createIfAbsent(id, value);
      const { record, stored } = await observe(id);
      if (stored) return false;
      const outcome = await storage.records.commit({
        operationId: storage.ids.create(),
        edits: [
          {
            recordId: ticketRecordId(storage, id),
            expectedRevision: record.revision,
            replace: json(value),
            ...(record.deleted ? { deleted: false } : {}),
          },
        ],
      });
      return outcome.state !== "refused";
    },
    delete: async (id: string, beforeCommit?: () => Promise<void>) => {
      const recordId = ticketRecordId(storage, id);
      if (await useCollection(id)) return deleteLegacy(id, beforeCommit);
      let record = await storage.records.read(recordId);
      if (!record.exists) {
        // Older projects may still have this ticket in the legacy collection.
        await migratePlannerStorage({ storage });
        record = await storage.records.read(recordId);
      }
      if (!live(record)) return record.deleted;
      await beforeCommit?.();
      for (let attempt = 0; attempt < 5; attempt++) {
        const outcome = await storage.records.commitIfCurrent({
          operationId: storage.ids.create(),
          edits: [{ recordId, expectedRevision: record.revision, deleted: true }],
        });
        if (outcome) {
          if (outcome.state === "refused" || outcome.state === "needs-attention")
            throw new Error(outcome.reason ?? "Ticket deletion was refused");
          return true;
        }
        record = await storage.records.read(recordId);
        if (!live(record)) return record.deleted;
      }
      throw new Error(`Ticket ${id} kept changing while deleting`);
    },
  };
};

// Reads add the number fields from core, so saves drop them. Commands return flat `tagIds`;
// records store `tags`.
export const ticketRecord = (ticket: StoredTicket) => {
  const {
    shorthand: _shorthand,
    aliases: _aliases,
    tagIds: _tagIds,
    ...record
  } = ticket as StoredTicket & {
    shorthand?: string;
    aliases?: string[];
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
    if (await records.updateIfUnchanged(id, observed.revision, ticketRecord(next), observed.stored)) return next;
  }
};
