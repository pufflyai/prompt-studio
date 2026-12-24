import { defineCommand, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { linkedWorkspacePages, workspaceTicketLinks } from "../data/linked-workspaces";
import { plannerOwnerFor } from "../data/ticket-resource-hierarchy";
import { inBatches, ticketSelectionPage } from "../data/ticket-selection";

export type TicketCleanupContext = Pick<
  ExtensionContextBase,
  "storage" | "settings" | "workspaces" | "activity" | "logger" | "resources"
> & { extensionId?: string; projectId?: string };

const workspaceHasActiveTickets = async (
  ctx: TicketCleanupContext,
  workspaceId: string,
  linked: Set<string>,
  selected: Set<string>,
) => {
  const ids: string[] = [];
  const active = async () =>
    (
      await ticketSelectionPage(ctx.storage, {
        limit: 1,
        where: {
          all: [
            { field: "id", op: "in", value: ids },
            { field: "archived", op: "ne", value: true },
          ],
        },
      })
    ).records.length > 0;
  for await (const ref of workspaceTicketLinks(ctx, workspaceId)) {
    if (
      (ref.extensionId && ref.extensionId !== plannerOwnerFor(ctx)) ||
      (ctx.projectId && ref.projectId && ref.projectId !== ctx.projectId)
    )
      return true;
    if (selected.has(ref.id)) linked.add(ref.id);
    ids.push(ref.id);
    if (ids.length === 100) {
      if (await active()) return true;
      ids.length = 0;
    }
  }
  return ids.length > 0 && (await active());
};

export const reportCleanupFailure = async (
  ctx: Pick<TicketCleanupContext, "activity" | "logger" | "projectId" | "extensionId">,
  ids: string[],
  body = "Workspace cleanup failed. Check the workspace list and retry any remaining deletions.",
) => {
  const { projectId, extensionId } = ctx;
  if (!projectId || !extensionId) return;
  await inBatches(ids, async (id) => {
    try {
      await ctx.activity.publish(
        { projectId, extensionId, type: "ticket", id },
        {
          kind: "comment",
          key: crypto.randomUUID(),
          body,
        },
      );
    } catch {
      ctx.logger.warn("Could not record workspace cleanup failure.", { id });
    }
  });
};

export const deleteUnusedLinkedWorkspaces = async (
  ctx: TicketCleanupContext,
  tickets: { id: string }[],
  deleted = false,
) => {
  const selected = new Set(tickets.map(({ id }) => id));
  const affected = new Set<string>();
  try {
    if ((await ctx.settings.get("tickets.deleteLinkedWorkspaces")) === false) return;
    const failures: unknown[] = [];
    let failureCount = 0;
    for await (const workspaces of linkedWorkspacePages(ctx, tickets)) {
      await inBatches(workspaces, async (workspace) => {
        if (
          workspace.is_default ||
          workspace.isDefault ||
          workspace.capabilities?.delete === false ||
          workspace.provider_capabilities_json?.delete === false
        )
          return;
        const linked = new Set<string>();
        if (!(await workspaceHasActiveTickets(ctx, workspace.id, linked, selected)))
          await ctx.workspaces.delete(workspace.id).catch((error) => {
            for (const id of linked) affected.add(id);
            failureCount++;
            if (failures.length < 20) failures.push(error);
          });
      });
    }
    if (failureCount) throw new AggregateError(failures, `${failureCount} workspace deletions failed`);
  } catch (error) {
    const errors = error instanceof AggregateError ? error.errors : [error];
    const body =
      "Workspace cleanup failed. " +
      errors.map((item) => (item instanceof Error ? item.message : String(item))).join("; ");
    ctx.logger.warn(body);
    if (deleted) return "Ticket deleted. Workspace cleanup failed. Check the workspace list for any remaining folders.";
    if (error instanceof AggregateError) await reportCleanupFailure(ctx, [...affected]);
    else
      await reportCleanupFailure(
        ctx,
        [...selected],
        "Workspace cleanup could not be verified for this archive operation.",
      );
  }
};

export const cleanupTicketWorkspacesCommand = defineCommand({
  id: "cleanup-ticket-workspaces",
  title: "Clean up archived ticket workspaces",
  mutating: true,
  automation: true,
  params: { ticketIds: params.json<string[]>() },
  async run(ctx, { ticketIds }) {
    if (!Array.isArray(ticketIds) || ticketIds.length > 100 || ticketIds.some((id) => typeof id !== "string"))
      throw new Error("Clean up at most 100 tickets per job");
    const page = await ticketSelectionPage(ctx.storage, {
      limit: 100,
      where: {
        all: [
          { field: "id", op: "in", value: ticketIds },
          { field: "archived", op: "eq", value: true },
        ],
      },
    });
    const tickets = page.records.map(({ fields }) => ({ id: String(fields.id) }));
    await deleteUnusedLinkedWorkspaces(ctx, tickets);
  },
});
