import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { readStableTicketPage } from "./read-ticket-page";
import { navigationModel, ticketColumnModel, ticketOrderModel } from "./ticket-order-model";
export const ticketOrderPage = async (
  storage: ExtensionStorageApi,
  plan: keyof typeof ticketOrderModel.plans | keyof typeof ticketColumnModel.plans | "selected",
  offset = 0,
  limit = 100,
  args?: Record<string, string | string[]>,
) =>
  readStableTicketPage(offset !== 0, async () => {
    const models = storage.records.readModels;
    const source = Object.hasOwn(ticketColumnModel.plans, plan) ? ticketColumnModel : ticketOrderModel;
    const prepared = await models.prepare({ bundle: plan === "selected" ? navigationModel.id : source.id });
    try {
      const { selection } = await models.select({ binding: prepared.binding, plan, args });
      return await models.project({ selection, offset, limit });
    } finally {
      await prepared.close();
    }
  });
