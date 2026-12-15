import type { ExtensionContextBase, KanbanRendererMove } from "@pstdio/sdk/extensions";
import { ticketsCollection } from "../data/collections";
import { readTicketOrderChange } from "../data/indexed-ticket-order";
import { ensureTicketStorage } from "../data/read-migrated-tickets";
import { ticketWithAttributes } from "../data/ticket-attributes";
import type { Ticket } from "../data/types";
import { withQueuedWriteGuard, withWriteGuard } from "../data/write-guard";
import { emitPlannerTicketsChanged } from "../events";
import { deadlineOrNone, milestonePlacements, placeInMilestone, readMilestones } from "../milestones/store";

export const moveTicketOnBoard = async (
  ctx: Pick<
    ExtensionContextBase,
    "storage" | "events" | "projectId" | "extensionId" | "settings" | "resources" | "commands" | "extensionId" | "files"
  >,
  input: KanbanRendererMove,
) => {
  const collection = ticketsCollection(ctx);
  const { milestone, ...attributes } = input.attributes;
  if (input.order === undefined && milestone === undefined) {
    let changed = false;
    const saved = await collection.changeStored(input.rowId, async (current) => {
      const identity = await ctx.resources.identity({ kind: "ticket", id: input.rowId });
      const next = identity ? await ticketWithAttributes(ctx.storage, current, attributes) : current;
      changed = next !== current;
      return changed ? { ...next, updatedAt: new Date().toISOString() } : current;
    });
    if (!saved || !changed) return { changed: 0 };
    await emitPlannerTicketsChanged(ctx, { ticketId: input.rowId });
    return { changed: 1 };
  }

  const { changed, planChanged } = await withQueuedWriteGuard(ctx, "ticket-order", async () => {
    await ensureTicketStorage(ctx);
    const existing = await collection.get(input.rowId);
    if (!existing) return { changed: 0, planChanged: false };
    const moving = await ticketWithAttributes(ctx.storage, existing, attributes);
    const changes = new Map<string, Ticket>(
      (input.order ? await readTicketOrderChange(ctx, input.rowId, input.order.beforeRowId) : []).map((ticket) => [
        ticket.id,
        ticket,
      ]),
    );
    const position = changes.get(existing.id)?.position;
    if (moving !== existing || changes.has(existing.id)) {
      changes.set(existing.id, { ...moving, position: changes.get(existing.id)?.position ?? existing.position });
    }
    const save = async (savePlan?: () => Promise<void>) => {
      const now = new Date().toISOString();
      for (const ticket of changes.values())
        await collection.change(ticket.id, async (current) => ({
          ...(await ticketWithAttributes(ctx.storage, current, attributes)),
          position: position ?? current.position,
          updatedAt: now,
        }));
      await savePlan?.();
      return { changed: changes.size, planChanged: Boolean(savePlan) };
    };
    if (milestone === undefined) return save();
    return withWriteGuard(ctx, "plan", async () => {
      const metadata = await readMilestones(ctx.storage);
      const deadlineId = typeof milestone === "string" && milestone ? deadlineOrNone(metadata, milestone) : null;
      const current = (await milestonePlacements(ctx.storage).get(input.rowId))?.deadlineId ?? null;
      if (current === deadlineId) return save();
      return save(async () => {
        await placeInMilestone(ctx.storage, { ticketId: input.rowId, deadlineId });
      });
    });
  });
  if (changed || planChanged) await emitPlannerTicketsChanged(ctx, { ticketId: input.rowId });
  return { changed };
};
