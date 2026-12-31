import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
export const requireWorkspace = async (ctx: ExtensionContextBase, resource?: ResourceRef, id?: string) => {
  const workspace = await ctx.workspaces.get(id ?? resource?.id ?? "");
  if (!workspace || workspace.device || workspace.projectId !== ctx.project.id)
    throw new Error("A workspace on this device is required.");
  return workspace;
};
