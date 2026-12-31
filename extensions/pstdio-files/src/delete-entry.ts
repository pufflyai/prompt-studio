import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { selectionAfterDelete } from "./file-selection";
import { requireWorkspace } from "./files";
import { filePath, workspaceTarget } from "./model";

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
