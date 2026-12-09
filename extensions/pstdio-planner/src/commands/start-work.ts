import { type CommandContext, defineCommand, l10n, type ParamsOf, params } from "@pstdio/sdk/extensions";
import { workspaceTicketLinks } from "../data/linked-workspaces";
import { renderOwnedTemplate } from "../data/template-store";
import { readReadinessWarnings } from "../data/ticket-readiness";
import { withWriteGuard } from "../data/write-guard";
import { ticketMenuSlots } from "../resource-kinds";
import {
  createAnchoredWorkspace,
  harnessInput,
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

const existingWorkspace = async (
  ctx: CommandContext,
  ticket: { id: string; shorthand: string },
  workspaceId: string,
) => {
  const workspace = await ctx.workspaces.get(workspaceId);
  if (!workspace || workspace.project_id !== ctx.projectId) throw new Error(`Unknown workspace "${workspaceId}".`);
  if (!(await isLinked(ctx, workspace.id, ticket.id)))
    throw new Error(
      `Workspace "${workspaceId}" is not linked to ${ticket.shorthand}. Link it with pst pstdio.planner link first.`,
    );
  await requireIdleProjectFolder(ctx, workspace);
  await requireReadyWorkspace(ctx, workspace);
  return { ...(await resolveTicketAnchor(ctx, ticket.id)), workspace };
};

// Work always starts. Unfinished prerequisites and open requests come back as warnings and open the prompt.
// One start runs at a time per project, so two quick starts cannot both pass the project-folder check.
export const startWork = (ctx: CommandContext, commandParams: ParamsOf<typeof startWorkParams>) =>
  withWriteGuard(
    ctx,
    "start-work",
    () => start(ctx, commandParams),
    () => {
      throw new Error("Another ticket is starting. Retry when it has started.");
    },
  );

async function start(ctx: CommandContext, commandParams: ParamsOf<typeof startWorkParams>) {
  const { ticket: stored, warnings } = await readReadinessWarnings(ctx, resolveTicket(ctx, commandParams));
  const { anchor, ticket, workspace } = commandParams.workspaceId
    ? await existingWorkspace(ctx, stored, commandParams.workspaceId)
    : await createAnchoredWorkspace(ctx, { ticket: stored.id }, commandParams.workspace);
  const session = await ctx.sessions.create({
    title: `Implement ticket: ${stored.shorthand}`,
    workspaceId: workspace.id,
    anchors: [anchor],
    ...harnessInput(commandParams.agent),
    prompt: await renderOwnedTemplate(ctx, "implement-ticket", {
      ticket: stored.shorthand,
      workspaceId: workspace.id,
      warnings: warnings.map(({ message }) => `- ${message}`).join("\n"),
    }),
  });
  return { ticket, workspace, session: { ...session, workspace_id: workspace.id }, warnings };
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
