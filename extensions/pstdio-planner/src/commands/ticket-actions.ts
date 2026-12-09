import {
  type CommandContext,
  defineCommand,
  type ExtensionWorkspace,
  type JsonObject,
  l10n,
  params,
  type ResourceAnchor,
  sessionBrowser,
  type TemplateParam,
} from "@pstdio/sdk/extensions";
import { linkedWorkspacePages } from "../data/linked-workspaces";
import { findTicket } from "../data/resolve";
import { renderOwnedTemplate } from "../data/template-store";
import { plannerOwnerFor, readTicketParentLookup, ticketResourceIdentity } from "../data/ticket-resource-hierarchy";
import { withTicketTagIds } from "../data/ticket-tags";
import type { Ticket } from "../data/types";
import { notifyProposalRefined, resolveProposalRefinedNotification } from "../planner-notifications";
import { ticketMenuSlots } from "../resource-kinds";

export const openActionSession = (
  ctx: Pick<CommandContext, "navigation">,
  session: { id: string; title?: string; status?: string },
) => {
  ctx.navigation.open({
    kind: "panel",
    panel: sessionBrowser.panels.conversation,
    open: "preview",
    resource: {
      type: "session",
      id: session.id,
      extensionId: "pstdio",
      label: session.title,
      ...(session.status ? { metadata: { status: session.status } } : {}),
    },
  });
};

export const ticketActionParams = {
  ticket: params.text({ label: "Ticket", resolvedFrom: "resource" }),
  rowId: params.text({ label: "Ticket row", resolvedFrom: "resource" }),
  agent: params.harness({ label: "Model" }),
};

const selectedTicketParams = {
  ticket: ticketActionParams.ticket,
  agent: ticketActionParams.agent,
};

const nonEmptyText = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export const resolveTicket = (
  ctx: Pick<CommandContext, "attachment" | "resource">,
  commandParams: { ticket?: string; rowId?: string },
) => {
  const ticket = nonEmptyText(commandParams.ticket) ?? nonEmptyText(commandParams.rowId);
  if (ticket) return ticket;

  if (ctx.resource?.type === "ticket") return ctx.resource.id;
  if (ctx.attachment?.resource?.type === "ticket") return ctx.attachment.resource.id;

  throw new Error("Ticket is required.");
};

export const resolveTicketIdentity = async (
  ctx: Pick<CommandContext<{ ticket?: string; rowId?: string }>, "storage" | "resources">,
  ticketRef: string,
) => {
  const ticket = await findTicket(ctx, ticketRef);
  const id = ticket?.id ?? ticketRef;
  const shorthand = nonEmptyText(ticket?.shorthand) ?? ticketRef;

  return { id, shorthand, ticket: ticket ?? { id, shorthand } };
};

const ticketHierarchyMetadata = async (
  ctx: Pick<CommandContext<{ ticket?: string; rowId?: string }>, "extensionId" | "storage" | "resources">,
  ticket: Ticket | undefined,
) => {
  if (!ticket) return undefined;
  const parentLookup = await readTicketParentLookup(ctx, new Map([[ticket.id, ticket]]));
  return ticketResourceIdentity(ticket, parentLookup, plannerOwnerFor(ctx)).metadata;
};

export const resolveTicketAnchor = async (
  ctx: Pick<CommandContext<{ ticket?: string; rowId?: string }>, "extensionId" | "projectId" | "storage" | "resources">,
  ticketRef: string,
) => {
  const { id, shorthand, ticket } = await resolveTicketIdentity(ctx, ticketRef);
  const storedTicket = "title" in ticket ? ticket : undefined;
  const hierarchyMetadata = await ticketHierarchyMetadata(ctx, storedTicket);

  return {
    anchor: {
      type: "ticket",
      id,
      projectId: ctx.projectId,
      extensionId: ctx.extensionId,
      label: shorthand,
      role: "primary",
      shorthand,
      metadata: hierarchyMetadata ?? {},
    } satisfies ResourceAnchor,
    shorthand,
    ticket,
  };
};

const ticketTemplateVars = (ticket: string, template: string | undefined) => ({
  ticket,
  ...(template ? { templateName: template } : {}),
});

export const harnessInput = (agent: { harnessId: string; model?: string } | undefined) =>
  agent ? { harness: agent } : {};

export const requireReadyWorkspace = async (ctx: Pick<CommandContext, "workspaces">, workspace: ExtensionWorkspace) => {
  if (workspace.setup_error) throw new Error(workspace.setup_error);
  if (workspace.provider_state && workspace.provider_state !== "ready") {
    const result = await ctx.workspaces.resolve(workspace.id);
    if (result.state === "ready") return;
    if (result.state === "provisioning")
      throw new Error("Wait for workspace setup to finish, then open ticket work again.");
    throw new Error(result.error?.message ?? "Check the workspace status before opening ticket work.");
  }
  if (workspace.initializing) throw new Error("Workspace setup is still running. Try again when it finishes.");
  if (workspace.execution_kind === "local" && !workspace.root_path) {
    throw new Error("Attach a project folder in settings before opening ticket work.");
  }
};

// The project folder has no isolation, so ticket work there runs one session at a time.
export const requireIdleProjectFolder = async (ctx: Pick<CommandContext, "sessions">, folder: ExtensionWorkspace) => {
  const writers = await ctx.sessions.query({
    workspaceId: folder.id,
    status: ["queued", "in_progress", "awaiting_input"],
    includeArchived: true,
    limit: 1,
  });
  if (writers.items.length)
    throw new Error(
      "Another session is running in the project folder. Wait for it to finish, or start the work in another workspace.",
    );
};

type WorkspaceContext = Pick<
  CommandContext<{ ticket?: string; rowId?: string }>,
  "extensionId" | "projectId" | "resource" | "attachment" | "storage" | "resources" | "workspaces" | "sessions"
>;

const isLinkedToTicket = async (ctx: WorkspaceContext, workspaceId: string, ticketId: string) => {
  for await (const page of linkedWorkspacePages(ctx, [{ id: ticketId }]))
    if (page.some(({ id }) => id === workspaceId)) return true;
  return false;
};

const unchanged = async () => {};

// Without a chosen provider, ticket work gets a Git worktree. The worktree provider is offered
// only for a local Git folder; otherwise work runs in the project folder. Work in the project
// folder is linked by `claim` once the caller has checked that the folder is idle; `release`
// removes a link the provider added if the caller refuses the folder.
export const prepareTicketWorkspace = async (
  ctx: WorkspaceContext,
  ticketRef: string,
  provider?: { providerId: string; params?: JsonObject },
) => {
  const { anchor, shorthand, ticket } = await resolveTicketAnchor(ctx, ticketRef);
  const home = await ctx.workspaces.getDefault();
  const folder = home?.project_id === ctx.projectId ? home : null;
  const folderRef = folder && { type: "workspace", id: folder.id, extensionId: "pstdio", projectId: ctx.projectId };
  const chosen =
    provider ??
    ((await ctx.workspaces.listProviders()).some(({ id }) => id === "pstdio.worktree")
      ? { providerId: "pstdio.worktree" }
      : undefined);
  if (!chosen) {
    if (!folder || !folderRef) throw new Error("Attach a project folder in settings before opening ticket work.");
    return {
      anchor,
      ticket,
      workspace: folder,
      inProjectFolder: true,
      claim: () => ctx.resources.addAnchors(folderRef, [{ ...anchor, role: "context" }]),
      release: unchanged,
    };
  }
  // Only a chosen provider can hand back the project folder; a Git worktree is always new.
  const wasLinked = provider && folder ? await isLinkedToTicket(ctx, folder.id, anchor.id) : true;
  const workspace = await ctx.workspaces.create({
    projectId: ctx.projectId,
    shorthandBase: shorthand,
    anchors: [anchor],
    ...chosen,
  });
  const inProjectFolder = folder?.id === workspace.id;
  return {
    anchor,
    ticket,
    workspace,
    inProjectFolder,
    claim: unchanged,
    release:
      inProjectFolder && !wasLinked && folderRef
        ? () => ctx.resources.removeAnchors(folderRef, [{ type: "ticket", id: anchor.id }])
        : unchanged,
  };
};

export const createWorkspaceCommand = defineCommand({
  id: "create-workspace",
  title: "Create workspace",
  params: {
    ticket: ticketActionParams.ticket,
    rowId: ticketActionParams.rowId,
    provider_id: params.text({ label: "Workspace provider", required: true }),
    params: params.json<JsonObject>(),
  },
  async run(ctx, commandParams) {
    const { anchor, shorthand, ticket } = await resolveTicketAnchor(ctx, resolveTicket(ctx, commandParams));
    const workspace = await ctx.workspaces.create({
      project_id: ctx.projectId,
      shorthand_base: shorthand,
      anchors: [anchor],
      provider_id: commandParams.provider_id,
      params: commandParams.params,
    });
    return { ticket, workspace };
  },
});

export const refineTicketCommand = defineCommand({
  id: "refine-ticket",
  title: "Refine ticket",
  menus: [
    {
      slot: ticketMenuSlots.headerOverflow,
      label: l10n("kanbanRenderers.tickets.rowActions.refineTicket", "Refine ticket"),
      icon: "sparkles",
    },
  ],
  params: {
    ...selectedTicketParams,
    template: {
      type: "template",
      templateType: "ticket",
      label: "Ticket template",
      required: false,
    } as TemplateParam<false>,
    context: params.longText({ label: "Additional context", required: false }),
  },
  async run(ctx, commandParams) {
    const { agent, context, template } = commandParams;
    const ticketRef = resolveTicket(ctx, commandParams);
    const { anchor, shorthand } = await resolveTicketAnchor(ctx, ticketRef);
    const variables = {
      ...ticketTemplateVars(shorthand, template),
      ...(context ? { additionalContext: context } : {}),
    };
    const session = await ctx.sessions.create({
      title: `Refine ticket: ${shorthand}`,
      anchors: [anchor],
      ...harnessInput(agent),
      prompt: await renderOwnedTemplate(ctx, "refine-ticket", variables),
    });

    openActionSession(ctx, session);
    return session;
  },
});

export const proposalRefinedCommand = defineCommand({
  id: "proposal-refined",
  title: "Mark proposal refined",
  cli: {
    examples: ["pstdio pstdio.planner proposal-refined --id PS-1"],
  },
  params: {
    id: params.text({ label: "Ticket", required: true }),
  },
  async run(ctx, commandParams) {
    const ticket = await findTicket(ctx, commandParams.id);
    if (!ticket) throw new Error(`Unknown ticket "${commandParams.id}"`);
    await notifyProposalRefined(ctx, ticket);
    return { ticket: withTicketTagIds(ticket), notified: true };
  },
});

export const approveProposalCommand = defineCommand({
  id: "approve-proposal",
  title: "Approve proposal",
  params: {
    ticket: selectedTicketParams.ticket,
  },
  async run(ctx, commandParams) {
    const ticketRef = resolveTicket(ctx, commandParams);
    const ticket = await findTicket(ctx, ticketRef);
    if (!ticket) throw new Error(`Unknown ticket "${ticketRef}"`);
    await resolveProposalRefinedNotification(ctx, ticket);
    return { ticket: withTicketTagIds(ticket), approved: true };
  },
});

export const breakIntoSubTicketsCommand = defineCommand({
  id: "break-into-sub-tickets",
  title: "Break into sub-tickets",
  menus: [
    {
      slot: ticketMenuSlots.headerOverflow,
      label: l10n("kanbanRenderers.tickets.rowActions.breakIntoSubTickets", "Break into sub-tickets"),
      icon: "list-tree",
    },
  ],
  params: {
    ...ticketActionParams,
    template: {
      type: "template",
      templateType: "ticket",
      label: "Ticket template",
      required: false,
    } as TemplateParam<false>,
  },
  async run(ctx, commandParams) {
    const { agent, template } = commandParams;
    const ticketRef = resolveTicket(ctx, commandParams);
    const { anchor, shorthand } = await resolveTicketAnchor(ctx, ticketRef);

    const session = await ctx.sessions.create({
      title: `Break into sub-tickets: ${shorthand}`,
      anchors: [anchor],
      ...harnessInput(agent),
      prompt: await renderOwnedTemplate(ctx, "create-sub-tickets", ticketTemplateVars(shorthand, template)),
    });
    openActionSession(ctx, session);
    return session;
  },
});
