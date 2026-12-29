import { defineCommand, type ExtensionContextBase, params, type ResourceRef } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { entryName, filePath, joinPath, parentPath, workspaceTarget } from "./model";

export const requireWorkspace = async (ctx: ExtensionContextBase, resource?: ResourceRef, id?: string) => {
  const workspace = await ctx.workspaces.get(id ?? resource?.id ?? "");
  if (!workspace || workspace.device || workspace.projectId !== ctx.project.id)
    throw new Error("A workspace on this device is required.");
  return workspace;
};
export const publish = async (ctx: ExtensionContextBase) => ctx.events.emit(changed, {});
const createParams = { parent: params.text(), name: params.text({ required: true }) };
export const createFile = defineCommand({
  id: "create-file",
  title: "New file",
  cli: true,
  mutating: true,
  params: createParams,
  async run(ctx, args) {
    const workspace = await requireWorkspace(ctx, ctx.resource);
    const path = joinPath(args.parent ?? "", args.name);
    await ctx.workspaces.createFile(workspace.id, path, { content: "" });
    await publish(ctx);
    ctx.navigation.open(workspaceTarget(workspace, ctx.project.id, { workspaceFilePath: path }));
  },
});
export const createDirectory = defineCommand({
  id: "create-directory",
  title: "New folder",
  cli: true,
  mutating: true,
  params: createParams,
  async run(ctx, args) {
    const workspace = await requireWorkspace(ctx, ctx.resource);
    await ctx.workspaces.createDirectory(workspace.id, joinPath(args.parent ?? "", args.name));
    await publish(ctx);
  },
});
export const renameEntry = defineCommand({
  id: "rename-entry",
  title: "Rename entry",
  cli: true,
  mutating: true,
  params: { path: params.text({ required: true }), name: params.text({ required: true }) },
  async run(ctx, args) {
    const workspace = await requireWorkspace(ctx, ctx.resource);
    const destination = joinPath(parentPath(args.path), entryName(args.name));
    if (destination === args.path) return;
    await ctx.workspaces.moveEntry(workspace.id, args.path, destination);
    await publish(ctx);
    const selected = filePath(ctx.resource);
    if (selected === args.path || selected?.startsWith(`${args.path}/`))
      ctx.navigation.open(
        workspaceTarget(workspace, ctx.project.id, {
          workspaceFilePath: destination + selected.slice(args.path.length),
        }),
      );
  },
});
