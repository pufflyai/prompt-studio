import { type CommandContext, defineCommand, l10n, type ParamsOf, params } from "@pstdio/sdk/extensions";
import { workspaceTicketLinks } from "../data/linked-workspaces";
import { renderOwnedTemplate } from "../data/template-store";
import { readReadinessWarnings } from "../data/ticket-readiness";
import { withWriteGuard } from "../data/write-guard";
import { ticketMenuSlots } from "../resource-kinds";
import {
  harnessInput,
  prepareTicketWorkspace,
  requireIdleProjectFolder,
  requireReadyWorkspace,
  resolveTicket,
  resolveTicketAnchor,
  ticketActionParams,
} from "./ticket-actions";

const startWorkParams = {
  ...ticketActionParams,
  workspace: params.workspace({ label: "Workspace" }),
  workspaceId: params.text({
    label: "Existing workspace",
    description: "Continue in this linked workspace with a new conversation instead of creating a workspace.",
  }),
};

const isLinked = async (ctx: CommandContext, workspaceId: string, ticketId: string) => {
  for await (const ref of workspaceTicketLinks(ctx, workspaceId)) if (ref.id === ticketId) return true;
  return false;
};

// Read from the ticket's side: a ticket has few links, while the project folder may have many.
const ticketLinksWorkspace = async (ctx: CommandContext, ticketId: string, workspaceId: string) => {
  let cursor: string | undefined;
  do {
    const page = await ctx.resources.queryAnchors({
      resource: { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
      direction: "both",
      limit: 100,
      cursor,
    });
    for (const { source, target } of page.items) {
      const other = source.type === "ticket" && source.id === ticketId ? target : source;
      if (other.type === "workspace" && other.id === workspaceId) return true;
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return false;
};

const startRefused = (ctx: CommandContext, reason: string) =>
  new Error(reason, { cause: ctx.commands.reject({ reason }) });

const existingWorkspace = async (
  ctx: CommandContext,
  ticket: { id: string; shorthand: string },
  workspaceId: string,
) => {
  const workspace = await ctx.workspaces.get(workspaceId);
  if (!workspace || workspace.project_id !== ctx.projectId)
    throw startRefused(ctx, `Unknown workspace "${workspaceId}".`);
  if (!(await isLinked(ctx, workspace.id, ticket.id)))
    throw startRefused(
      ctx,
      `Workspace "${workspaceId}" is not linked to ${ticket.shorthand}. Link it with pst pstdio.planner link first.`,
    );
  if (workspace.device && (workspace.isDefault || workspace.is_default || workspace.provider_id === "pstdio.root"))
    throw startRefused(ctx, `Start work from ${workspace.device.name} to use its project folder.`);
  const home = await ctx.workspaces.getDefault();
  return {
    ...(await resolveTicketAnchor(ctx, ticket.id)),
    workspace,
    inProjectFolder: home?.id === workspace.id,
    linkFolder: false,
  };
};

const busy = Symbol("busy");

// Work always starts. Unfinished prerequisites and open requests come back as warnings and open the prompt.
export async function startWork(ctx: CommandContext, commandParams: ParamsOf<typeof startWorkParams>) {
  const { ticket: stored, warnings } = await readReadinessWarnings(ctx, resolveTicket(ctx, commandParams));
  const target = commandParams.workspaceId
    ? await existingWorkspace(ctx, stored, commandParams.workspaceId)
    : await prepareTicketWorkspace(ctx, stored.id, commandParams.workspace);
  const { anchor, ticket, workspace } = target;
  const launch = async (prompt: string, onRefused?: () => Promise<void>) => {
    try {
      const session = await ctx.sessions.create({
        title: `Implement: (${stored.shorthand}) ${"title" in ticket && ticket.title ? ticket.title : "Untitled"}`,
        workspaceId: workspace.id,
        deviceId: workspace.device?.id,
        anchors: [anchor],
        ...harnessInput(commandParams.agent),
        prompt,
      });
      return { ticket, workspace, session: { ...session, workspace_id: workspace.id }, warnings };
    } catch (error) {
      // A failed response can follow session admission. Roll back only an explicit refusal.
      if (error instanceof Error && error.name === "SessionCreateRefused") {
        await onRefused?.();
        throw startRefused(ctx, error.message);
      }
      throw error;
    }
  };
  const prompt = await renderOwnedTemplate(ctx, "implement-ticket", {
    ticket: stored.shorthand,
    workspaceId: workspace.id,
    warnings: warnings.map(({ message }) => `- ${message}`).join("\n"),
  });
  if (!target.inProjectFolder) {
    if (!workspace.device) await requireReadyWorkspace(ctx, workspace);
    return launch(prompt);
  }
  // One project-folder start at a time, so two quick starts cannot both find the folder idle,
  // and a start that fails removes only the link it added itself.
  const folderRef = { type: "workspace", id: workspace.id, extensionId: "pstdio", projectId: ctx.projectId };
  const result = await withWriteGuard<Awaited<ReturnType<typeof launch>> | typeof busy>(
    ctx,
    "start-work-project-folder",
    async () => {
      await requireIdleProjectFolder(ctx, workspace);
      await requireReadyWorkspace(ctx, workspace);
      const adds = target.linkFolder && !(await ticketLinksWorkspace(ctx, ticket.id, workspace.id));
      if (adds) await ctx.resources.addAnchors(folderRef, [{ ...anchor, role: "context" }]);
      return launch(prompt, async () => {
        if (adds) await ctx.resources.removeAnchors(folderRef, [{ type: "ticket", id: ticket.id }]);
      });
    },
    () => busy,
  );
  if (result === busy) {
    const reason = "Another ticket is starting in the project folder. Retry when it has started.";
    throw new Error(reason, { cause: ctx.commands.reject({ code: "project_folder_busy", reason }) });
  }
  return result;
}

const implementationLabel = l10n("kanbanRenderers.tickets.rowActions.runAttempt", "Implement ticket");

export const startWorkCommand = defineCommand({
  id: "start-work",
  title: implementationLabel,
  mutating: true,
  cli: {
    description: "Create a workspace for the ticket and start its implementation conversation.",
    examples: ["pst pstdio.planner start-work --ticket PS-1"],
  },
  menus: [{ slot: ticketMenuSlots.headerOverflow, label: implementationLabel, icon: "play" }],
  params: startWorkParams,
  run: startWork,
});
