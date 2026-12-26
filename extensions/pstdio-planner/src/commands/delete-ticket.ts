import {
  type CommandContext,
  defineCommand,
  defineHook,
  type ExtensionContextBase,
  l10n,
  params,
  projectEvents,
} from "@pstdio/sdk/extensions";
import { findStoredTicket } from "../data/resolve";
import { cleanupEdit, clearCleanup, findCleanup, localCleanupPage, readCleanup } from "../data/ticket-deletion";
import { deleteTicketBlobs } from "../data/ticket-file-content";
import { ticketDeletionState, ticketRecords } from "../data/ticket-records";
import { queueTicketWrite } from "../data/ticket-write-queue";
import { emitPlannerTicketsChanged } from "../events";
import { ticketMenuSlots } from "../resource-kinds";
import { ticketRefFromCommandContext } from "./ticket-command-ref";

import { deleteUnusedLinkedWorkspaces } from "./ticket-workspace-cleanup";

const finishDeletion = async (ctx: CommandContext, ticketId: string, intentId?: string) => {
  const cleanup = await readCleanup(ctx, ticketId);
  if (!cleanup || (intentId !== undefined && cleanup.intentId !== intentId)) return;
  // Old markers support explicit CLI repair only. A shared record never authorizes
  // a different device to remove its local files or workspaces.
  if (intentId !== undefined || cleanup.deviceId !== undefined) {
    if (cleanup.deviceId !== (await ctx.workspaces.getDevice()).deviceId) return;
  }
  if (!(await ctx.storage.records.deletion(cleanup.recordId))) return;
  const state = await ticketDeletionState(ctx.storage, ticketId);
  // Keep the marker until relay ordering accepts the tombstone.
  if (state === "pending" && cleanup.intentId) return null;
  if (state !== "deleted") return;
  const legacy = cleanup.legacyRecordId;
  await emitPlannerTicketsChanged(ctx, { ticketId, deleted: true, ...(legacy ? { legacyRecordId: legacy } : {}) });
  await deleteTicketBlobs(ctx.storage, ticketId);
  // Discover linked workspaces before removing the ticket's anchor links.
  const warning = await deleteUnusedLinkedWorkspaces(ctx, [{ id: ticketId }], true);
  await ctx.resources.removed({ type: "ticket", id: ticketId });
  await clearCleanup(ctx, cleanup.record);
  return warning;
};

export const cleanupDeletedTicketCommand = defineCommand({
  id: "cleanup-deleted-ticket",
  title: "Clean up deleted ticket",
  mutating: true,
  automation: true,
  params: {
    ticketId: params.text({ required: true }),
    intentId: params.text({ required: true }),
  },
  async run(ctx, { ticketId, intentId }) {
    if (!intentId) return;
    const warning = await queueTicketWrite(ticketId, () => finishDeletion(ctx, ticketId, intentId));
    if (warning === null) await queueSweep(ctx);
    if (warning) throw new Error(warning);
  },
});

const enqueueCleanup = (ctx: ExtensionContextBase, job: { ticketId: string; intentId: string }) =>
  ctx.automation.enqueue({
    command: cleanupDeletedTicketCommand.ref,
    key: `delete-cleanup:${job.intentId}`,
    input: { params: job },
  });

// Delayed retries share a project-scoped admission and deadline. Pace pages
// beyond the host's one-minute admission window, even while every ticket is offline.
const queueSweep = async (ctx: ExtensionContextBase, after?: string, retry = false): Promise<void> => {
  const deadline = (Math.floor(Date.now() / 60_000) + 2) * 60_000;
  await ctx.automation.enqueue({
    command: resumeTicketCleanupCommand.ref,
    key: after ? `delete-cleanup-page:${ctx.storage.records.ids.create()}` : `delete-cleanup-retry:${deadline}`,
    notBefore: new Date(deadline).toISOString(),
    input: { params: after ? { after, retry } : {} },
  });
};

export const resumeTicketCleanupCommand = defineCommand({
  id: "resume-ticket-cleanup",
  title: "Resume ticket cleanup",
  mutating: true,
  automation: true,
  params: { after: params.text(), retry: params.boolean() },
  async run(ctx, { after, retry }) {
    const { deviceId } = await ctx.workspaces.getDevice();
    const page = await localCleanupPage(ctx, deviceId, after);
    const warnings: string[] = [];
    for (const { ticketId, intentId } of page.jobs) {
      try {
        const warning = await queueTicketWrite(ticketId, () => finishDeletion(ctx, ticketId, intentId));
        if (warning === null) retry = true;
        else if (warning) warnings.push(`${ticketId}: ${warning}`);
      } catch (error) {
        ctx.logger.warn("Ticket cleanup will retry.", { ticketId, error: String(error) });
        retry = true;
      }
    }
    if (page.next || retry) await queueSweep(ctx, page.next ?? undefined, retry);
    if (warnings.length) throw new Error(warnings.join("\n"));
  },
});

export const recoverTicketCleanupHook = defineHook({
  id: "recover-ticket-cleanup",
  event: projectEvents.opened,
  async run(ctx) {
    try {
      const { deviceId } = await ctx.workspaces.getDevice();
      if (!(await localCleanupPage(ctx, deviceId)).hasRows) return;
      // Admit the first page now but run it in the next admission window.
      // Even at one run per minute it can then schedule its own continuation.
      await queueSweep(ctx);
    } catch (error) {
      ctx.logger.warn("Ticket cleanup will retry when the host restarts.", { error: String(error) });
    }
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
          const edit = await cleanupEdit(ctx, ref, ref, recordId);
          // Reserve the first attempt before committing. The ticket queue keeps
          // this worker behind the atomic tombstone and cleanup marker.
          await enqueueCleanup(ctx, { ticketId: ref, intentId: edit.replace.intentId });
          return edit;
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
        await ticketRecords(ctx.storage).delete(id, (recordId) => cleanupEdit(ctx, id, ref, recordId));
      } else if (!cleanup && !(await ticketDeletionState(ctx.storage, id))) {
        throw new Error(`Unknown ticket "${ref}"`);
      }
      return finishDeletion(ctx, id);
    });
    if (warning === null) await queueSweep(ctx);
    if (warning) await ctx.notify.toast({ type: "warning", message: warning });
    return { id, ...(warning ? { warning } : {}) };
  },
});
