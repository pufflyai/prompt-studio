import { defineCommand, l10n, type RelatedResourceOpenings } from "@pstdio/sdk/extensions";
import { workspaceRelatedResourcesRef } from "./attachments";

export const relatedOpenings = defineCommand({
  id: "related-openings",
  title: l10n("command.relatedOpenings", "Related workspace resources"),
  cli: true,
  async run(ctx): Promise<RelatedResourceOpenings> {
    const resource = ctx.resource;
    if (resource?.extensionId !== "pstdio" || resource.type !== "workspace") return [];
    const workspace = !resource.device ? await ctx.workspaces.get(resource.id) : null;
    const attachments =
      workspace &&
      (await ctx.workspaces.attachments?.list(workspace.id).catch((error: unknown) => {
        ctx.logger.warn("Could not read related workspace resources.", {
          workspaceId: workspace.id,
          error: String(error),
        });
        return [];
      }));
    const resources =
      workspace && attachments?.length
        ? [
            {
              resource: workspaceRelatedResourcesRef(ctx.project.id, workspace.id),
              autoOpen: true,
              region: "secondary" as const,
              open: "preview" as const,
            },
          ]
        : [];
    if (workspace?.isDefault) return resources;
    const { items } = await ctx.sessions.query({ workspaceId: resource.id, limit: 1, orderBy: "lastActivity" });
    const latest = items[0];
    return latest
      ? [
          ...resources,
          {
            resource: {
              type: "session",
              extensionId: "pstdio",
              projectId: ctx.project.id,
              id: latest.id,
              label: latest.title,
              ...(latest.device ? { device: latest.device } : {}),
            },
            autoOpen: true,
            region: "side" as const,
            open: "preview" as const,
          },
        ]
      : resources;
  },
});
