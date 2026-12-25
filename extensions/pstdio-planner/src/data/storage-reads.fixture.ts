import type { ExtensionStorageApi, RecordView } from "@pstdio/sdk/extensions";
import { TICKET_KEY_PREFIX } from "./ticket-record-address";

export const ticketIdOfRecord = (recordId: string) => {
  if (!recordId.startsWith("[")) return recordId;
  const keys = JSON.parse(recordId) as unknown[];
  const key = keys.at(-1);
  if (typeof key !== "string") return;
  if (keys.at(-2) === "tickets") return key;
  return key.startsWith(TICKET_KEY_PREFIX) ? key.slice(TICKET_KEY_PREFIX.length) : undefined;
};

const ticketKind = (kind: string) => kind === "ticket" || kind === "tickets";

// A single logical lookup checks all three addresses, including missing rows.
// Report each logical ID once per call, and count only successful writes.
export const observeTicketRecords = (storage: ExtensionStorageApi) => {
  const reads: string[] = [];
  const writes: string[] = [];
  const scans: string[] = [];
  const records = storage.records;
  const observe = (ids: string[], rows: readonly (RecordView | null | undefined)[]) => {
    const found = new Set<string>();
    for (const [index, id] of ids.entries()) {
      const row = rows[index];
      if (row && !ticketKind(row.kind)) continue;
      const key = ticketIdOfRecord(id);
      if (key) found.add(key);
    }
    reads.push(...found);
  };
  const observed: ExtensionStorageApi = {
    ...storage,
    records: {
      ...records,
      async get(id) {
        const row = await records.get(id);
        observe([id], [row]);
        return row;
      },
      async getMany(ids) {
        const rows = await records.getMany(ids);
        observe(ids, rows);
        return rows;
      },
      async query(input) {
        if (!input.where || !Object.keys(input.where).length) scans.push(input.kind);
        const page = await records.query(input);
        if (ticketKind(input.kind))
          observe(
            page.rows.map((row) => row.id),
            page.rows,
          );
        return page;
      },
      async commit(group) {
        const outcome = await records.commit(group);
        if (outcome.state !== "refused")
          for (const edit of group.edits) {
            if (!ticketKind(edit.kind)) continue;
            const id = ticketIdOfRecord(edit.id);
            if (id) writes.push(id);
          }
        return outcome;
      },
    },
  };
  return { storage: observed, reads, writes, scans };
};

export const observeStorageReads = (storage: ExtensionStorageApi) => {
  const observed = observeTicketRecords(storage);
  return {
    storage: observed.storage,
    get reads() {
      return [...observed.reads.map((id) => `tickets/${id}`), ...observed.scans.map((kind) => `${kind}/*`)];
    },
  };
};
