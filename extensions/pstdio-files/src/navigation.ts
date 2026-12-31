import { defineCommand, workbenchCommands } from "@pstdio/sdk/extensions";
import { workspaceTarget } from "./model";

export const openFiles = defineCommand({
  id: "open-files",
  title: "Open project files",
  cli: true,
  palette: [{ group: "Files", icon: "files" }],
  async run(ctx) {
    const workspace = await ctx.workspaces.getDefault();
    if (!workspace) {
      ctx.navigation.open({ kind: "command", target: { command: workbenchCommands.chooseProjectFolder } });
      return;
    }
    const target = workspaceTarget(workspace, ctx.project.id);
    ctx.navigation.open(target);
  },
});
