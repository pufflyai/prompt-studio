import { defineCommand, type ExtensionContextBase, l10n, params, type RecordModelWindow } from "@pstdio/sdk/extensions";
import { linkedWorkspacePage } from "../data/linked-workspaces";
import { migratePlannerStorage } from "../data/migrate-storage";
import { findStoredTicket } from "../data/resolve";
import { ticketWithCurrentTitle, withTicketIdentity } from "../data/ticket-identity";
import { ticketOrderPage } from "../data/ticket-order-model";
import { changeTicketRecord } from "../data/ticket-records";
import { inBatches } from "../data/ticket-selection";
import { withTicketTagIds } from "../data/ticket-tags";
import { queueTicketWrite, queueTicketWrites } from "../data/ticket-write-queue";
import { emitPlannerTicketsChanged, plannerTicketsChanged } from "../events";
import { ticketMenuSlots } from "../resource-kinds";
import { ticketRefFromCommandContext } from "./ticket-command-ref";
import {
  cleanupTicketWorkspacesCommand,
  deleteUnusedLinkedWorkspaces,
  reportCleanupFailure,
} from "./ticket-workspace-cleanup";

const ARCHIVE_ALL_COLUMN_ACTION = "archive_all";

export const archiveTicketCommand = defineCommand({
  id: "archive-ticket",
  mutating: true,
  title: "Archive ticket",
  cli: { examples: ["pst pstdio.planner archive-ticket --id PS-1"] },
  menus: [
    {
      slot: ticketMenuSlots.headerOverflow,
      label: l10n("kanbanRenderers.tickets.rowActions.archive", "Archive"),
      icon: "archive",
      placement: "last",
      when: { metadata: { archived: false } },
    },
  ],
  async run(ctx, commandParams) {
    const existing = await findStoredTicket(ctx, ticketRefFromCommandContext(ctx, commandParams));
    if (!existing) return null;

    const saved = await queueTicketWrite(existing.id, () =>
      changeTicketRecord(ctx.storage, existing.id, (current) => ({
        ...current,
        archived: true,
        updatedAt: new Date().toISOString(),
      })),
    );
    if (!saved) return null;
    const next = await withTicketIdentity(ctx, ticketWithCurrentTitle(saved));

    if (ctx.source === "dashboard") await enqueueArchivedCleanup(ctx, [next.id]);
    else await deleteUnusedLinkedWorkspaces(ctx, [next]);
    await emitPlannerTicketsChanged(ctx, { ticketId: next.id });

    return withTicketTagIds(next);
  },
});

const archiveSelectedTickets = (
  ctx: Pick<ExtensionContextBase, "storage">,
  selected: RecordModelWindow,
  column: string,
) => {
  const ids = selected.rows.map(({ fields }) => String(fields.logical));
  const { records } = ctx.storage;
  return queueTicketWrites(ids, async () => {
    let current = selected;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!current.rows.length) return [];
      const updatedAt = new Date().toISOString();
      const result = await records.commit({
        operationId: records.ids.create(),
        conditional: true,
        observed: current.observed,
        edits: current.rows.map(({ id, fields }) => {
          const prefix = fields.importedId ? "/value" : "";
          // Include the selected status in the condition so a concurrent column move wins.
          return {
            id,
            kind: fields.importedId ? "tickets" : "ticket",
            set: { [`${prefix}/statusId`]: column, [`${prefix}/archived`]: true, [`${prefix}/updatedAt`]: updatedAt },
          };
        }),
      });
      if (result.state !== "refused") return current.rows.map(({ fields }) => String(fields.logical));
      current = await ticketOrderPage(ctx.storage, "columnIds", 0, 100, { ids, column });
    }
    throw new Error("Tickets kept changing during archival. Retry the column action.");
  });
};

type ArchiveContext = Pick<
  ExtensionContextBase,
  | "events"
  | "activity"
  | "logger"
  | "projectId"
  | "extensionId"
  | "storage"
  | "workspaces"
  | "settings"
  | "resources"
  | "automation"
>;

const enqueueArchivedCleanup = async (ctx: ArchiveContext, archived: string[], discoverLinks = false) => {
  try {
    if ((await ctx.settings.get("tickets.deleteLinkedWorkspaces")) === false) return;
    const linked = discoverLinks
      ? await linkedWorkspacePage(
          ctx,
          archived.map((id) => ({ id })),
          undefined,
          1,
        ).catch(() => undefined)
      : undefined;
    if (!linked || linked.items.length)
      await ctx.automation.enqueue({
        command: cleanupTicketWorkspacesCommand.ref,
        input: { params: { ticketIds: archived } },
        key: `archive-cleanup:${ctx.storage.records.ids.create()}`,
      });
  } catch (error) {
    ctx.logger.warn("Could not enqueue workspace cleanup.", { error: String(error) });
    await inBatches(archived, async (id) => {
      const linked = await linkedWorkspacePage(ctx, [{ id }], undefined, 1).catch(() => undefined);
      if (!linked || linked.items.length)
        await reportCleanupFailure(ctx, [id], "Could not queue the workspace cleanup check after archival.");
    });
  }
};

export const archiveTicketColumnAction = async (ctx: ArchiveContext, input: { columnId: string; actionId: string }) => {
  if (input.actionId !== ARCHIVE_ALL_COLUMN_ACTION) return { archivedCount: 0 };
  let archivedCount = 0;
  await migratePlannerStorage(ctx);
  let after = "";
  let cleanup = Promise.resolve();
  try {
    for (;;) {
      const page = await ticketOrderPage(ctx.storage, "column", 0, 100, { after, column: input.columnId });
      if (!page.rows.length) break;
      const archived = await archiveSelectedTickets(ctx, page, input.columnId);
      archivedCount += archived.length;
      // Durable jobs retain bounded IDs, not detached closures holding every archived body.
      // At most one preceding page discovers/queues cleanup while this page writes.
      await cleanup;
      cleanup = archived.length ? enqueueArchivedCleanup(ctx, archived, true) : Promise.resolve();
      after = String(page.rows.at(-1)!.fields.logical);
      if (page.rows.length < 100) break;
    }
  } finally {
    await cleanup;
  }

  // Tickets are durable and cleanup jobs are queued before the board refreshes.
  await ctx.events.emit(plannerTicketsChanged, {});

  return { archivedCount };
};

export const archiveTicketColumnActionCommand = defineCommand({
  id: "ticket-column-action",
  title: "Run ticket column action",
  params: {
    columnId: params.text({ required: true }),
    actionId: params.text({ required: true }),
  },
  run: archiveTicketColumnAction,
});
