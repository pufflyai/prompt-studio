import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "./migrate-storage";
import { migrateArrivingTicketOrder } from "./migrate-ticket-order";

export const ensureTicketStorage = async (ctx: Pick<ExtensionContextBase, "storage" | "files">) => {
  await migratePlannerStorage(ctx);
  await migrateArrivingTicketOrder(ctx.storage);
};
