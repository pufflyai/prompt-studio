import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { emitPlannerTicketsChanged } from "../events";
import { ticketsCollection } from "./collections";
import { reconcileDependencyBlockers } from "./reconcile-dependency-blockers";
import { readMergeDestination } from "./workflow-statuses";

export const markTicketsDone = async (
  ctx: Pick<ExtensionContextBase, "storage" | "settings" | "events" | "projectId" | "extensionId" | "resources">,
  ticketIds: string[],
  beforeWrite?: () => Promise<unknown>,
) => {
  if ((await ctx.settings.get("tickets.markDoneOnMerge")) === false) return;
  const { status: done, reason } = await readMergeDestination(ctx);
  if (!done) return { reason };
  const tickets = ticketsCollection(ctx);
  for (const id of new Set(ticketIds)) {
    let changed = false;
    await tickets.changeStored(id, async (ticket) => {
      if (ticket.archived || ticket.statusId === done.id) return ticket;
      await beforeWrite?.();
      changed = true;
      return { ...ticket, statusId: done.id, blockedReason: null, updatedAt: new Date().toISOString() };
    });
    if (changed) await emitPlannerTicketsChanged(ctx, { ticketId: id });
  }
  await reconcileDependencyBlockers(ctx);
};
