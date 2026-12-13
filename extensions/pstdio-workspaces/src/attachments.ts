import {
  defineCommand,
  defineResourceKind,
  defineView,
  type ExtensionContextBase,
  l10n,
  params,
  type ResourceListRendererRow,
  type ResourceRef,
  viewDataEvents,
  type WorkspaceAttachment,
  workbenchResourceKinds,
  workspaceSlots,
} from "@pstdio/sdk/extensions";
import { workspaceResource } from "./model";
import { workspacePages } from "./refs";

export const attachmentsTitle = l10n("attachments.title", "Related resources");
export const attachmentDetailsTitle = l10n("attachments.details", "Resource details");
const extensionId = "pstdio.workspaces";
const attachmentType = "workspace-attachment";
const refreshEvents = [
  viewDataEvents.workspaceAttachmentsChanged,
  viewDataEvents.workspacesChanged,
  viewDataEvents.resourcesChanged,
];

const attachmentResource = (projectId: string, workspaceId: string, attachment: WorkspaceAttachment): ResourceRef => ({
  type: attachmentType,
  id: `${workspaceId}:${attachment.id}`,
  extensionId,
  projectId,
  label: attachment.label,
  icon: attachment.kind === "scratch" ? "folder" : "paperclip",
});

const listAttachments = (ctx: ExtensionContextBase, workspaceId?: string) =>
  workspaceId && ctx.workspaces.attachments ? ctx.workspaces.attachments.list(workspaceId) : Promise.resolve([]);

const findAttachment = async (ctx: ExtensionContextBase, resource?: ResourceRef) => {
  if (resource?.type !== attachmentType) return null;
  const [workspaceId, id, extra] = resource.id.split(":");
  if (!workspaceId || !id || extra !== undefined) return null;
  const entry = (await listAttachments(ctx, workspaceId)).find((item) => item.id === id);
  return entry && { workspaceId, entry };
};

const linkedTarget = async (ctx: ExtensionContextBase, resource?: ResourceRef) => {
  if (!resource) return undefined;
  const [opening] = await ctx.resources.resolveOpenings([resource]);
  const target = opening?.target;
  if (!target || target.kind === "compound" || target.region) return target;
  return { ...target, region: "side" as const, open: target.open ?? ("preview" as const) };
};

const resolveAttachment = defineCommand({
  id: "resolve-attachment",
  title: l10n("attachments.resolve", "Resolve related workspace resource"),
  readOnly: true,
  async run(ctx) {
    const match = await findAttachment(ctx, ctx.resource);
    return match ? attachmentResource(ctx.project.id, match.workspaceId, match.entry) : null;
  },
});

export const workspaceAttachment = defineResourceKind({
  id: attachmentType,
  label: l10n("attachments.resource", "Related resource"),
  icon: "paperclip",
  resolve: resolveAttachment.ref,
});

const openAttachments = defineCommand({
  id: "open-attachments",
  title: attachmentsTitle,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      icon: "link",
      when: {
        resourceType: [workbenchResourceKinds.workspace],
        metadata: { workspaceReadOnly: false },
      },
    },
  ],
  async run(ctx) {
    const workspace = await ctx.workspaces.get(ctx.resource?.id ?? "");
    if (workspace && !workspace.device)
      ctx.navigation.open({
        kind: "page",
        page: workspacePages.attachments,
        resource: workspaceResource(workspace, ctx.project.id),
      });
  },
});

const listAttachmentRecords = defineCommand({
  id: "list-attachments",
  title: l10n("attachments.list", "List related workspace resources"),
  cli: { path: ["attachments", "list"] },
  readOnly: true,
  params: { workspaceId: params.text({ required: true }) },
  async run(ctx, { workspaceId }) {
    return listAttachments(ctx, workspaceId);
  },
});

const openDetails = (ctx: ExtensionContextBase, match: { workspaceId: string; entry: WorkspaceAttachment }) =>
  ctx.navigation.open({
    kind: "page",
    page: workspacePages.attachmentDetails,
    region: "side",
    open: "preview",
    resource: attachmentResource(ctx.project.id, match.workspaceId, match.entry),
  });

const viewAttachmentDetails = defineCommand({
  id: "view-attachment-details",
  title: attachmentDetailsTitle,
  readOnly: true,
  async run(ctx) {
    const match = await findAttachment(ctx, ctx.resource);
    if (match) openDetails(ctx, match);
  },
});

export const attachmentCommands = [resolveAttachment, openAttachments, listAttachmentRecords, viewAttachmentDetails];

const workspaceAttachmentRows = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
): Promise<ResourceListRendererRow[]> => {
  const attachments = await listAttachments(ctx, workspaceId);
  return attachments.map((attachment) => {
    const resource = attachmentResource(ctx.project.id, workspaceId, attachment);
    return {
      id: resource.id,
      title: attachment.label,
      icon: resource.icon,
      resource,
      attributes: {
        kind: attachment.kind,
        owner: attachment.ownerId,
        status: attachment.cleanupFailed ? "failed" : "attached",
      },
    };
  });
};

export const attachmentsView = defineView({
  id: "attachments",
  title: attachmentsTitle,
  body: {
    kind: "resourceList",
    refreshEvents,
    hideToolbar: true,
    rowActions: [
      {
        id: "details",
        label: attachmentDetailsTitle,
        icon: "info",
        command: viewAttachmentDetails.ref,
      },
    ],
    async onRowActivate(ctx, { row }) {
      const match = await findAttachment(ctx, row.resource);
      if (!match) return;
      const target = await linkedTarget(ctx, match.entry.resource);
      if (target) ctx.navigation.open(target);
      else openDetails(ctx, match);
    },
    async query(ctx, { renderer }) {
      return {
        rows: renderer.resource ? await workspaceAttachmentRows(ctx, renderer.resource.id) : [],
        attributes: [
          {
            id: "kind",
            label: l10n("attachments.kind", "Type"),
            displayable: true,
            type: {
              kind: "enum",
              options: [
                { value: "scratch", label: l10n("attachments.scratch", "Scratch folder") },
                { value: "resource", label: l10n("attachments.managed", "Managed resource") },
              ],
            },
          },
          { id: "owner", label: l10n("attachments.owner", "Owner"), displayable: true, type: { kind: "string" } },
          {
            id: "status",
            label: l10n("attachments.status", "Status"),
            displayable: true,
            type: {
              kind: "enum",
              options: [
                { value: "attached", label: l10n("attachments.attached", "Attached") },
                { value: "failed", label: l10n("attachments.failed", "Cleanup failed") },
              ],
            },
          },
        ],
      };
    },
    defaultSettings: { displayProperties: ["kind", "owner", "status"], showChildren: false },
  },
});

export const attachmentDetailsView = defineView({
  id: "related-resource-details",
  title: attachmentDetailsTitle,
  body: {
    kind: "controls",
    refreshEvents,
    async query(ctx, { renderer }) {
      const match = await findAttachment(ctx, renderer.resource);
      if (!match) {
        return {
          readOnly: true,
          params: [{ id: "status", name: "Status", type: "readOnly", value: "This resource is no longer available." }],
        };
      }
      const { entry } = match;
      const target = await linkedTarget(ctx, entry.resource);
      const linked = target
        ? {
            id: "linked",
            name: "Linked resource",
            type: "actions" as const,
            options: [{ id: "open", name: "Open resource", icon: "arrow-up-right" }],
          }
        : { id: "linked", name: "Linked resource", type: "readOnly" as const, value: "Unavailable" };
      return {
        params: [
          {
            id: "kind",
            name: "Type",
            type: "readOnly",
            value: entry.kind === "scratch" ? "Scratch folder" : "Managed resource",
          },
          { id: "owner", name: "Owner", type: "readOnly", value: entry.ownerId },
          {
            id: "status",
            name: "Status",
            type: "readOnly",
            value: entry.cleanupFailed ? "Cleanup failed" : "Attached",
          },
          {
            id: "reference",
            name: "Resource ID",
            type: "resource",
            defaultValue: entry.id,
            options: [{ id: entry.id, name: entry.id, icon: "copy", copyText: entry.id }],
          },
          ...(entry.resource ? [linked] : []),
        ],
      };
    },
    async onValueChange(ctx, { renderer, controlId, value }) {
      if (controlId !== "linked" || value !== "open") return;
      const match = await findAttachment(ctx, renderer.resource);
      const target = await linkedTarget(ctx, match?.entry.resource);
      if (target) ctx.navigation.open(target);
      else await ctx.notify.toast({ type: "warning", message: "This linked resource is no longer available." });
    },
  },
});
