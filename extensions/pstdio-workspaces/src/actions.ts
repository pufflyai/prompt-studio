import {
  type CommandContext,
  defineCommand,
  type JsonObject,
  type JsonValue,
  l10n,
  params,
  type ResourceAnchor,
  workbenchCommands,
} from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { selectionAfterDelete } from "./file-selection";
import { requireWorkspace } from "./files";
import { filePath, workspaceTarget } from "./model";

const renameWorkspace = async (ctx: CommandContext, input: { id: string; name: string }) => {
  const current = await requireWorkspace(ctx, undefined, input.id);
  if (current.isDefault) throw new Error("The project folder cannot be renamed here.");
  const workspace = await ctx.workspaces.rename(input.id, { name: input.name });
  await ctx.events.emit(changed, {});
  return workspace;
};
const createWorkspace = async (
  ctx: CommandContext,
  input: { providerId: string; params?: JsonObject; anchors?: ResourceAnchor[]; shorthandBase?: string },
) => {
  const { providerId, params: values, anchors, shorthandBase } = input;
  const workspace = await ctx.workspaces.create({ providerId, params: values, anchors, shorthandBase });
  await ctx.events.emit(changed, {});
  ctx.navigation.open(workspaceTarget(workspace, ctx.project.id));
  return workspace;
};
/** The host asks for the workspace type and its values before it runs this. */
export const createForm = defineCommand({
  id: "create-form",
  title: l10n("page.create", "Create workspace"),
  mutating: true,
  params: {
    workspace: params.workspace({ required: true, label: l10n("params.workspaceType", "Workspace type") }),
    anchors: params.json({ resolvedFrom: "resource" }),
    shorthandBase: params.text({ resolvedFrom: "resource" }),
  },
  run: (ctx, args) =>
    createWorkspace(ctx, {
      ...args.workspace,
      anchors: args.anchors as ResourceAnchor[] | undefined,
      shorthandBase: args.shorthandBase,
    }),
});

export const showCreate = defineCommand({
  id: "show-create",
  title: "New workspace",
  cli: true,
  palette: [{ group: "Workspaces", icon: "folder-plus" }],
  params: {
    anchors: params.json({ resolvedFrom: "resource" }),
    shorthand_base: params.text({ resolvedFrom: "resource" }),
  },
  async run(ctx, args) {
    const providers = await ctx.workspaces.listProviders();
    const root = await ctx.workspaces.getDefault();
    if (!providers.length && !root?.rootPath) {
      ctx.navigation.open({ kind: "command", target: { command: workbenchCommands.chooseProjectFolder } });
      return;
    }
    ctx.navigation.open({
      kind: "command",
      target: {
        command: createForm.ref,
        params: {
          ...(args.anchors ? { anchors: args.anchors as JsonValue } : {}),
          ...(args.shorthand_base ? { shorthandBase: args.shorthand_base } : {}),
        },
      },
    });
  },
});
export const showRename = defineCommand({
  id: "show-rename",
  title: "Rename workspace",
  cli: true,
  mutating: true,
  resourceMutation: { kind: "rename", resourceType: "workspace", idParam: "id", labelParam: "name" },
  params: {
    id: params.text({ resolvedFrom: "resource" }),
    name: params.text({ required: true, label: "Name" }),
  },
  async run(ctx, args) {
    const id = args.id ?? ctx.resource?.id;
    if (!id) throw new Error("Choose a workspace.");
    return renameWorkspace(ctx, { id, name: args.name });
  },
});
export const showDelete = defineCommand({
  id: "show-delete",
  title: "Delete workspace",
  mutating: true,
  resourceMutation: { kind: "remove", resourceType: "workspace", idParam: "id" },
  params: { id: params.text({ resolvedFrom: "resource" }) },
  async run(ctx, args) {
    const id = args.id ?? ctx.resource?.id;
    if (!id) throw new Error("Choose a workspace.");
    await remove.run(ctx, { id, confirmed: true });
  },
});
const entryConfirmation = {
  confirmation: {
    kind: "delete" as const,
    subjectParam: "path",
    confirmedParam: "confirmed",
    description: l10n("confirmation.deleteEntryDescription", "The entry and its contents will be permanently removed."),
    buttonLabel: l10n("confirmation.deleteEntryButton", "Delete"),
  },
};
export const showDeleteEntry = defineCommand({
  ...entryConfirmation,
  id: "show-delete-entry",
  title: "Delete entry",
  cli: true,
  mutating: true,
  params: { path: params.text({ required: true, resolvedFrom: "resource" }), confirmed: params.boolean() },
  async run(ctx, args) {
    const workspace = await requireWorkspace(ctx, ctx.resource);
    if (!args.confirmed) throw new Error("Confirm deleting this entry.");
    await removeEntry.run(ctx, {
      workspaceId: workspace.id,
      path: args.path,
      confirmed: true,
      selected: filePath(ctx.resource),
    });
  },
});
export const rename = defineCommand({
  id: "rename",
  title: "Rename workspace",
  cli: true,
  mutating: true,
  params: { id: params.text({ required: true }), name: params.text({ required: true }) },
  async run(ctx, args) {
    const workspace = await renameWorkspace(ctx, args);
    ctx.navigation.open(workspaceTarget(workspace, ctx.project.id));
    return workspace;
  },
});
export const remove = defineCommand({
  id: "delete",
  title: "Delete workspace",
  cli: true,
  mutating: true,
  params: { id: params.text({ required: true }), confirmed: params.boolean({ required: true }) },
  async run(ctx, args) {
    if (!args.confirmed) throw new Error("Confirm deleting this workspace.");
    const workspace = await requireWorkspace(ctx, undefined, args.id);
    if (workspace.isDefault || !workspace.capabilities?.delete) throw new Error("This workspace cannot be deleted.");
    await ctx.workspaces.delete(workspace.id);
    await ctx.events.emit(changed, {});
  },
});
export const removeEntry = defineCommand({
  id: "delete-entry",
  title: "Delete entry",
  cli: true,
  mutating: true,
  params: {
    workspaceId: params.text({ required: true }),
    path: params.text({ required: true }),
    confirmed: params.boolean({ required: true }),
    selected: params.text(),
  },
  async run(ctx, args) {
    if (!args.confirmed) throw new Error("Confirm deleting this entry.");
    const workspace = await requireWorkspace(ctx, undefined, args.workspaceId);
    await ctx.workspaces.deleteEntry(workspace.id, args.path);
    await ctx.events.emit(changed, {});
    const selected = selectionAfterDelete(args.selected ?? filePath(ctx.resource), args.path);
    ctx.navigation.open(workspaceTarget(workspace, ctx.project.id, selected ? { workspaceFilePath: selected } : {}));
  },
});
export const create = defineCommand({
  id: "create",
  title: "Create workspace",
  cli: true,
  mutating: true,
  params: {
    providerId: params.text({ required: true }),
    params: params.json<JsonObject>(),
    anchors: params.json<ResourceAnchor[]>(),
    shorthandBase: params.text(),
  },
  run: (ctx, args) => createWorkspace(ctx, args),
});
