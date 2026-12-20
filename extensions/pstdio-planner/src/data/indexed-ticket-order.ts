import { ticketsCollection } from "./collections";
import type { TicketContext } from "./ticket-identity";
import { ticketOrderPage } from "./ticket-order-model";

export const appendTicketPositionFromStorage = async (storage: TicketContext["storage"]) => {
  if ((await ticketOrderPage(storage, "unpositioned", 0, 1)).rows.length)
    throw new Error("Ticket order is waiting for the synced Planner update.");
  const last = (await ticketOrderPage(storage, "active", 0, 1)).rows[0];
  return storage.records.positions.between(last ? String(last.fields.position) : null, null);
};

export const readTicketOrderChange = async (ctx: TicketContext, rowId: string, beforeRowId?: string) => {
  const records = ticketsCollection(ctx);
  const moving = await records.get(rowId);
  if (!moving || moving.archived || rowId === beforeRowId) return [];
  const target = beforeRowId ? await records.get(beforeRowId) : undefined;
  const before = target && !target.archived ? target : undefined;
  if (!moving.position || (before && !before.position))
    throw new Error("Ticket order is waiting for the synced Planner update.");
  const previous = (
    before?.position
      ? await ticketOrderPage(ctx.storage, "previous", 0, 1, { logical: rowId, before: before.position })
      : await ticketOrderPage(ctx.storage, "except", 0, 1, { logical: rowId })
  ).rows[0];
  const lower = previous ? String(previous.fields.position) : undefined;
  if ((!lower || moving.position > lower) && (!before || moving.position < before.position!)) return [];
  return [{ ...moving, position: ctx.storage.records.positions.between(lower ?? null, before?.position ?? null) }];
};
