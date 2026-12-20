import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "./migrate-storage";
import { migrateArrivingTicketOrder } from "./migrate-ticket-order";
import { ticketOrderPage } from "./ticket-order-model";
import { ticketRecords } from "./ticket-records";

export const ensureTicketStorage = async (ctx: Pick<ExtensionContextBase, "storage" | "files">) => {
  await migratePlannerStorage(ctx);
  const missing = (await ticketOrderPage(ctx.storage, "unpositioned", 0, 1)).rows[0];
  if (!missing) return;
  const row = await ticketRecords(ctx.storage).get(String(missing.fields.logical));
  if (row) await migrateArrivingTicketOrder(ctx.storage, [row]);
};
