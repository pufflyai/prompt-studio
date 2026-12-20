import type { ExtensionStorageApi, RecordEdit, RecordMigrationIds } from "@pstdio/sdk/extensions";
import { ticketOrderPage } from "./ticket-order-model";
import { ticketRecords } from "./ticket-records";
import type { StoredTicket } from "./types";

const save = async (storage: ExtensionStorageApi, observed: string, edits: RecordEdit[]) => {
  if (!edits.length) return;
  const { records } = storage;
  const result = await records.commit({ operationId: records.ids.create(), conditional: true, observed, edits });
  if (result.state === "refused") throw new Error("Planner ticket order changed during migration. Retry the upgrade.");
};

// Ranks must remain stable until every ticket has a position. A restarted
// migration derives the same position from the original rank and identity.
export const migrateTicketOrder = async (storage: ExtensionStorageApi, migration: RecordMigrationIds) => {
  for (let offset = 0; ; offset += 100) {
    const { rows, observed } = await ticketOrderPage(storage, "ordered", offset);
    const edits: RecordEdit[] = [];
    for (const [i, { id, fields }] of rows.entries()) {
      if (fields.position) continue;
      if (typeof fields.logical !== "string") throw new Error("Ticket without an identity");
      const imported = typeof fields.importedId === "string";
      edits.push({
        id,
        kind: imported ? "tickets" : "ticket",
        set: { [imported ? "/value/position" : "/position"]: migration.position(offset + i, fields.logical) },
      });
    }
    await save(storage, observed, edits);
    if (rows.length < 100) break;
  }
};

export const migrateArrivingTicketOrder = async (storage: ExtensionStorageApi, rows: StoredTicket[]) => {
  if (!rows.some((row) => !row.position)) return rows;
  let last = (await ticketOrderPage(storage, "last", 0, 1)).rows[0]?.fields.position;
  for (;;) {
    const page = await ticketOrderPage(storage, "unpositioned");
    if (!page.rows.length) break;
    const edits: RecordEdit[] = [];
    for (const { id, fields } of page.rows) {
      const imported = typeof fields.importedId === "string";
      const path = imported ? "/value" : "";
      last = storage.records.positions.between(typeof last === "string" ? last : null, null);
      edits.push({
        id,
        kind: imported ? "tickets" : "ticket",
        set: { [`${path}/position`]: last },
        unset: [`${path}/sortOrder`],
      });
    }
    await save(storage, page.observed, edits);
    if (page.rows.length < 100) break;
  }
  const current = await Promise.all(rows.map((row) => ticketRecords(storage).get(row.id)));
  return current.filter((item) => item !== undefined);
};
