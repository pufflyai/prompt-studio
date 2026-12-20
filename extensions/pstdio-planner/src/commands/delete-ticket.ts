import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { findStoredTicket } from "../data/resolve";
import { cleanupEdit, clearCleanup, findCleanup, readCleanup } from "../data/ticket-deletion";
import { deleteTicketBlobs } from "../data/ticket-file-content";
import { isLegacyTicketAddress } from "../data/ticket-record-address";
import { ticketDeletionState, ticketRecords } from "../data/ticket-records";
import { queueTicketWrite } from "../data/ticket-write-queue";
import { emitPlannerTicketsChanged } from "../events";
import { ticketMenuSlots } from "../resource-kinds";
import { ticketRefFromCommandContext } from "./ticket-command-ref";

import { deleteUnusedLinkedWorkspaces } from "./ticket-workspace-cleanup";

const finishDeletion = async (ctx: CommandContext, ticketId: string, legacyRecordId?: string, attempt = 0) => {
  const state = await ticketDeletionState(ctx.storage, ticketId);
  if (state === "pending") {
    // A local delete can still be refused by relay ordering. Keep all linked data and
    // schedule another check without holding the command queue or a worker open.
    const delay = Math.min(900, 15 * 2 ** Math.max(0, attempt));
    await ctx.automation.enqueue({
      command: cleanupDeletedTicketCommand.ref,
      key: `delete-cleanup:${ctx.storage.records.ids.create()}`,
      notBefore: new Date(Date.now() + delay * 1000).toISOString(),
      input: { params: { ticketId, attempt: attempt + 1, ...(legacyRecordId ? { legacyRecordId } : {}) } },
    });
    return;
  }
  if (state !== "deleted") return;
  const cleanup = await readCleanup(ctx, ticketId);
  const legacy = cleanup?.legacyRecordId ?? legacyRecordId;
  await emitPlannerTicketsChanged(ctx, { ticketId, deleted: true, ...(legacy ? { legacyRecordId: legacy } : {}) });
  await deleteTicketBlobs(ctx.storage, ticketId);
  // Discover linked workspaces before removing the ticket's anchor links.
  const warning = await deleteUnusedLinkedWorkspaces(ctx, [{ id: ticketId }], true);
  await ctx.resources.removed({ type: "ticket", id: ticketId });
  if (cleanup) await clearCleanup(ctx, cleanup.record);
  return warning;
};

export const cleanupDeletedTicketCommand = defineCommand({
  id: "cleanup-deleted-ticket",
  title: "Clean up deleted ticket",
  mutating: true,
  automation: true,
  params: { ticketId: params.text({ required: true }), legacyRecordId: params.text(), attempt: params.number() },
  async run(ctx, { ticketId, legacyRecordId, attempt }) {
    const warning = await queueTicketWrite(ticketId, () => finishDeletion(ctx, ticketId, legacyRecordId, attempt));
    if (warning) throw new Error(warning);
  },
});

export const deleteTicketCommand = defineCommand({
  id: "delete-ticket",
  mutating: true,
  resourceMutation: { kind: "remove", resourceType: "ticket", idParam: "id" },
  title: "Delete ticket",
  cli: { examples: ["pst pstdio.planner delete-ticket --id PS-1"] },
  menus: [
    {
      slot: ticketMenuSlots.headerOverflow,
      label: l10n("kanbanRenderers.tickets.rowActions.delete", "Delete"),
      icon: "trash",
      placement: "last",
    },
  ],
  async run(ctx, commandParams) {
    const ref = ticketRefFromCommandContext(ctx, commandParams);
    if (ctx.source === "dashboard") {
      if (!ref) throw new Error("A ticket ID is required to delete a ticket.");
      const found = await queueTicketWrite(ref, () =>
        ticketRecords(ctx.storage).delete(ref, async (recordId) => {
          // Admit the durable job before committing. The job waits on this ticket's queue
          // and checks the tombstone, so a failed commit never removes a live ticket's data.
          await ctx.automation.enqueue({
            command: cleanupDeletedTicketCommand.ref,
            input: {
              params: {
                ticketId: ref,
                ...(isLegacyTicketAddress(ctx.storage, ref, recordId) ? { legacyRecordId: recordId } : {}),
              },
            },
            key: `delete-cleanup:${ctx.storage.records.ids.create()}`,
          });
        }),
      );
      if (!found) throw new Error(`Unknown ticket "${ref}"`);
      return { id: ref };
    }
    const ticket = await findStoredTicket(ctx, ref);
    const cleanup = ticket?.id === ref ? undefined : await findCleanup(ctx, ref);
    if (ticket && cleanup && ticket.id !== cleanup.ticketId) {
      throw new Error(`Ticket "${ref}" also matches a deletion in progress. Use a ticket ID.`);
    }
    const id = ticket?.id ?? cleanup?.ticketId ?? ref;
    const warning = await queueTicketWrite(id, async () => {
      if (ticket || (!cleanup && (await ticketRecords(ctx.storage).get(id)))) {
        await ticketRecords(ctx.storage).delete(id, async (recordId) => cleanupEdit(ctx, id, ref, recordId));
      } else if (!cleanup && !(await ticketDeletionState(ctx.storage, id))) {
        throw new Error(`Unknown ticket "${ref}"`);
      }
      return finishDeletion(ctx, id);
    });
    if (warning) await ctx.notify.toast({ type: "warning", message: warning });
    return { id, ...(warning ? { warning } : {}) };
  },
});
