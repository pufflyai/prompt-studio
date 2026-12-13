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

export const attachmentsTitle = l10n("attachments.title", "Attachments");
const extensionId = "pstdio.workspaces";
const attachmentType = "workspace-attachment";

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

const resolveAttachment = defineCommand({
  id: "resolve-attachment",
  title: l10n("attachments.resolve", "Resolve workspace attachment"),
  readOnly: true,
  async run(ctx) {
    const match = await findAttachment(ctx, ctx.resource);
    return match ? attachmentResource(ctx.project.id, match.workspaceId, match.entry) : null;
  },
});

export const workspaceAttachment = defineResourceKind({
  id: attachmentType,
  label: l10n("attachments.resource", "Workspace attachment"),
  icon: "paperclip",
  resolve: resolveAttachment.ref,
});

const openAttachments = defineCommand({
  id: "open-attachments",
  title: attachmentsTitle,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      icon: "paperclip",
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
  title: l10n("attachments.list", "List workspace attachments"),
  cli: { path: ["attachments", "list"] },
  readOnly: true,
  params: { workspaceId: params.text({ required: true }) },
  async run(ctx, { workspaceId }) {
    return listAttachments(ctx, workspaceId);
  },
});

export const attachmentCommands = [resolveAttachment, openAttachments, listAttachmentRecords];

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
      attributes: { owner: attachment.ownerId, status: attachment.cleanupFailed ? "failed" : "attached" },
    };
  });
};

export const attachmentsView = defineView({
  id: "attachments",
  title: attachmentsTitle,
  body: {
    kind: "resourceList",
    refreshEvents: [
      viewDataEvents.workspaceAttachmentsChanged,
      viewDataEvents.workspacesChanged,
      viewDataEvents.resourcesChanged,
    ],
    hideToolbar: true,
    async onRowActivate(ctx, { row }) {
      const match = await findAttachment(ctx, row.resource);
      const resource = match?.entry.resource;
      if (!resource) return;
      const [opening] = await ctx.resources.resolveOpenings([resource]);
      if (opening?.target) ctx.navigation.open(opening.target);
    },
    async query(ctx, { renderer }) {
      return {
        rows: renderer.resource ? await workspaceAttachmentRows(ctx, renderer.resource.id) : [],
        attributes: [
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
    defaultSettings: { displayProperties: ["owner", "status"], showChildren: false },
  },
});
