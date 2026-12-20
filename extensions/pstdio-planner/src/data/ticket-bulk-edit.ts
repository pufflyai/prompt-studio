import { publishTicketChanges } from "./ticket-activity";
import type { TicketContext } from "./ticket-identity";
import { ticketOrderPage } from "./ticket-order-model";
import { changeTicketRecord } from "./ticket-records";
import { inBatches } from "./ticket-selection";
import { queueTicketWrite } from "./ticket-write-queue";
import type { StoredTicket } from "./types";

export const reassignTicketStatuses = async (ctx: TicketContext, removed: string[], fallback: string | null) => {
  if (!removed.length) return;
  const selected = new Set(removed);
  let after = "";
  for (;;) {
    const { rows: page } = await ticketOrderPage(ctx.storage, "statuses", 0, 100, { ids: removed, after });
    if (!page.length) return;
    after = String(page.at(-1)!.fields.logical);
    await inBatches(page, ({ fields }) =>
      queueTicketWrite(String(fields.logical), async () => {
        let before: StoredTicket | undefined;
        const changed = await changeTicketRecord(ctx.storage, String(fields.logical), (current) => {
          before = undefined;
          if (!selected.has(current.statusId ?? "")) return current;
          before = current;
          return { ...current, statusId: fallback, updatedAt: new Date().toISOString() };
        });
        if (before && changed) await publishTicketChanges(ctx, before, changed);
      }),
    );
    if (page.length < 100) return;
  }
};
