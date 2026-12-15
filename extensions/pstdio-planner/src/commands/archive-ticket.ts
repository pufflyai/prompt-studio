import {
  defineCommand,
  type ExtensionContextBase,
  l10n,
  params,
  type StorageQueryRecord,
} from "@pstdio/sdk/extensions";
import { linkedWorkspacePage } from "../data/linked-workspaces";
import { findStoredTicket } from "../data/resolve";
import { ticketWithCurrentTitle, withTicketIdentity } from "../data/ticket-identity";
import { isLegacyTicketAddress } from "../data/ticket-record-address";
import { changeTicketRecord } from "../data/ticket-records";
import { inBatches, ticketSelectionPage } from "../data/ticket-selection";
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
  cli: { examples: ["pstdio pstdio.planner archive-ticket --id PS-1"] },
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
  selected: StorageQueryRecord[],
  columnId: string,
) =>
  queueTicketWrites(
    selected.map(({ fields }) => String(fields.id)),
    async () => {
      let current = selected;
      for (;;) {
        if (!current.length) return [];
        const updatedAt = new Date().toISOString();
        const outcome = await ctx.storage.records.commitIfCurrent({
          operationId: ctx.storage.ids.create(),
          edits: current.map(({ recordId, revision, fields }) => {
            const prefix = isLegacyTicketAddress(ctx.storage, String(fields.id), recordId) ? "/value" : "";
            return {
              recordId,
              expectedRevision: revision,
              set: { [`${prefix}/archived`]: true, [`${prefix}/updatedAt`]: updatedAt },
            };
          }),
        });
        if (outcome) {
          if (outcome.state === "refused" || outcome.state === "needs-attention")
            throw new Error(outcome.reason ?? "Ticket archival was refused");
          return current.map(({ fields }) => String(fields.id));
        }
        current = (
          await ticketSelectionPage(ctx.storage, {
            index: "ticket-status",
            limit: 100,
            where: {
              all: [
                { field: "id", op: "in", value: selected.map(({ fields }) => fields.id) },
                { field: "archived", op: "eq", value: false },
                { field: "statusId", op: "eq", value: columnId },
              ],
            },
          })
        ).records;
      }
    },
  );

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
        key: `archive-cleanup:${ctx.storage.ids.create()}`,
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
  let after: string | undefined;
  let cleanup = Promise.resolve();
  try {
    for (;;) {
      const page = await ticketSelectionPage(ctx.storage, {
        index: "ticket-status",
        after,
        where: {
          all: [
            { field: "archived", op: "eq", value: false },
            { field: "statusId", op: "eq", value: input.columnId },
          ],
        },
      });
      if (!page.records.length) break;
      const archived: string[] = [];
      archived.push(...(await archiveSelectedTickets(ctx, page.records, input.columnId)));
      archivedCount += archived.length;
      // Durable jobs retain bounded IDs, not detached closures holding every archived body.
      // At most one preceding page discovers/queues cleanup while this page writes.
      await cleanup;
      cleanup = archived.length ? enqueueArchivedCleanup(ctx, archived, true) : Promise.resolve();
      after = String(page.records.at(-1)!.fields.id);
      if (page.records.length < 100) break;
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
