import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { ticketsCollection } from "../data/collections";
import { findStoredTicket } from "../data/resolve";
import { deleteTicketBlobs } from "../data/ticket-file-content";
import { isLegacyTicketAddress } from "../data/ticket-record-address";
import { isDeletedTicket, ticketRecords } from "../data/ticket-records";
import { queueTicketWrite } from "../data/ticket-write-queue";
import { emitPlannerTicketsChanged } from "../events";
import { ticketMenuSlots } from "../resource-kinds";
import { ticketRefFromCommandContext } from "./ticket-command-ref";

import { deleteUnusedLinkedWorkspaces } from "./ticket-workspace-cleanup";

const cleanupRecordId = (ctx: CommandContext, ticketId: string) =>
  ctx.storage.records.id(`legacy-delete-cleanup:${ticketId}`);

const readLegacyCleanup = async (ctx: CommandContext, ticketId: string) => {
  const record = await ctx.storage.records.read(cleanupRecordId(ctx, ticketId));
  if (record.exists && !record.deleted && typeof record.value === "string") {
    return { ticketId, record, legacyRecordId: record.value };
  }
};

const findLegacyCleanup = async (ctx: CommandContext, ref: string) => {
  const direct = await readLegacyCleanup(ctx, ref);
  if (direct) return direct;
  const identities = await ctx.resources.findByShorthand({ kind: "ticket", shorthand: ref.trim().toUpperCase() });
  const matches = (await Promise.all(identities.map(({ id }) => readLegacyCleanup(ctx, id)))).filter(
    (match) => match !== undefined,
  );
  if (matches.length > 1) throw new Error(`Several deleted tickets match "${ref}". Use a ticket ID.`);
  return matches[0];
};

export const cleanupDeletedTicketCommand = defineCommand({
  id: "cleanup-deleted-ticket",
  title: "Clean up deleted ticket",
  mutating: true,
  automation: true,
  params: { ticketId: params.text({ required: true }), legacyRecordId: params.text() },
  async run(ctx, { ticketId, legacyRecordId }) {
    await queueTicketWrite(ticketId, async () => {
      if (!(await isDeletedTicket(ctx.storage, ticketId, legacyRecordId))) return;
      await emitPlannerTicketsChanged(ctx, { ticketId, deleted: true, ...(legacyRecordId ? { legacyRecordId } : {}) });
      // The linked workspaces are discovered before removing the ticket's anchor links.
      const warning = await deleteUnusedLinkedWorkspaces(ctx, [{ id: ticketId }], true);
      await ctx.resources.removed({ type: "ticket", id: ticketId });
      await deleteTicketBlobs(ctx.storage, ticketId);
      if (warning) throw new Error(warning);
    });
  },
});

export const deleteTicketCommand = defineCommand({
  id: "delete-ticket",
  mutating: true,
  resourceMutation: { kind: "remove", resourceType: "ticket", idParam: "id" },
  title: "Delete ticket",
  cli: { examples: ["pstdio pstdio.planner delete-ticket --id PS-1"] },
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
            key: `delete-cleanup:${ctx.storage.ids.create()}`,
          });
        }),
      );
      if (!found) throw new Error(`Unknown ticket "${ref}"`);
      return { id: ref };
    }
    const ticket = await findStoredTicket(ctx, ref);
    let cleanup = ticket?.id === ref ? undefined : await findLegacyCleanup(ctx, ref);
    if (ticket && cleanup && ticket.id !== cleanup.ticketId) {
      throw new Error(`Ticket "${ref}" also matches a deletion in progress. Use a ticket ID.`);
    }
    const id = ticket?.id ?? cleanup?.ticketId ?? ref;
    await ticketsCollection(ctx).delete(id, async (recordId) => {
      if (!isLegacyTicketAddress(ctx.storage, id, recordId)) return;
      // The collection index cannot look up a tombstone if synchronous cleanup has to be retried.
      const saved = await ctx.storage.records.commit({
        operationId: ctx.storage.ids.create(),
        edits: [{ recordId: cleanupRecordId(ctx, id), replace: recordId, deleted: false }],
      });
      if (saved.state === "refused" || saved.state === "needs-attention")
        throw new Error(saved.reason ?? "Could not save legacy ticket cleanup");
      cleanup = await readLegacyCleanup(ctx, id);
      if (!cleanup) throw new Error(`Could not read cleanup for ticket ${id}`);
    });
    const warning = ticket || cleanup ? await deleteUnusedLinkedWorkspaces(ctx, [{ id }], true) : undefined;
    await emitPlannerTicketsChanged(ctx, {
      ticketId: id,
      deleted: true,
      ...(cleanup ? { legacyRecordId: cleanup.legacyRecordId } : {}),
    });
    await ctx.resources.removed({ type: "ticket", id });
    if (cleanup) {
      const { recordId, revision } = cleanup.record;
      await ctx.storage.records.commitIfCurrent({
        operationId: ctx.storage.ids.create(),
        edits: [{ recordId, expectedRevision: revision, deleted: true }],
      });
    }
    if (warning) await ctx.notify.toast({ type: "warning", message: warning });
    return { id, ...(warning ? { warning } : {}) };
  },
});
