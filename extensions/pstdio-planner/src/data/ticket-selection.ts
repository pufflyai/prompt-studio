import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "./migrate-storage";
import { ticketOrderPage } from "./ticket-order-model";
import { readTicketRows } from "./ticket-record-address";
import { readTicketTags } from "./ticket-tag-storage";

type Selection = { plan: "tagKeys"; tagId: string } | { plan: "activeKeys" | "allKeys" | "blockerKeys" };
export const ticketTagSelection = (tagId: string): Selection => ({ plan: "tagKeys", tagId });

// A key boundary survives writes in a bulk command, unlike a revision-pinned cursor.
export async function* ticketKeyPages(storage: ExtensionStorageApi, selection: Selection) {
  await migratePlannerStorage({ storage });
  let after = "";
  for (;;) {
    const args: Record<string, string | string[]> = { after };
    if (selection.plan === "tagKeys") args.keys = [JSON.stringify([selection.tagId])];
    const { rows } = await ticketOrderPage(storage, selection.plan, 0, 100, args);
    if (!rows.length) return;
    yield rows;
    if (rows.length < 100) return;
    after = String(rows.at(-1)!.fields.logical);
  }
}

export async function* ticketRecordPages(storage: ExtensionStorageApi, selection: Selection = { plan: "allKeys" }) {
  for await (const page of ticketKeyPages(storage, selection)) {
    const tickets = await readTicketRows(
      storage,
      page.map(({ id, fields }) => ({ recordId: id, fields: { id: fields.logical } })),
    );
    yield tickets.flatMap((ticket) => (ticket ? [readTicketTags(ticket)] : []));
  }
}

export const inBatches = async <T>(rows: T[], write: (row: T) => Promise<unknown>) => {
  for (let offset = 0; offset < rows.length; offset += 8) await Promise.all(rows.slice(offset, offset + 8).map(write));
};
