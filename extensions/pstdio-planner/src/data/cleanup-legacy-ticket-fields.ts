import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { ticketOrderPage } from "./ticket-order-model";

// Only retire ranking inputs after every position is durable. Select keys
// without loading bodies and never replace a concurrent edit to ticket text.
export const cleanupLegacyTicketFields = async (storage: ExtensionStorageApi) => {
  const { records } = storage;
  for (;;) {
    const { rows, observed } = await ticketOrderPage(storage, "obsolete");
    if (!rows.length) return;
    const edits = rows.map(({ id, fields }) => {
      if (!fields.position) throw new Error("Cannot retire a ticket rank without its position");
      const imported = typeof fields.importedId === "string";
      const path = imported ? "/value" : "";
      return { id, kind: imported ? "tickets" : "ticket", unset: [`${path}/sortOrder`, `${path}/parallelizable`] };
    });
    const result = await records.commit({ operationId: records.ids.create(), conditional: true, observed, edits });
    if (result.state === "refused") throw new Error("Ticket changed during legacy field cleanup");
    if (rows.length < 100) return;
  }
};
