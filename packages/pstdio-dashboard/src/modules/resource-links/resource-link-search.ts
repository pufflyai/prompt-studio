import { resourceKey } from "@pstdio/sdk/extensions";
import { configuredResourceOpener } from "@/shared/workbench/resource-openers";
import { limitResourceTypes, resourcePickerLimit, type WorkbenchModuleContext } from "@/workbench/public/index";
import type { ResourceLinkCandidate, ResourceLinksService } from "@/workbench/public/react";
import { linkableResource } from "./resource-link-identity";

export const searchLinkResources = async (
  ctx: WorkbenchModuleContext,
  projectId: string,
  query: string,
  signal?: AbortSignal,
  page?: Parameters<ResourceLinksService["search"]>[2],
) => {
  signal?.throwIfAborted();
  const groups = await ctx.commandPaletteResources.queryProviders({
    query,
    limit: resourcePickerLimit,
    signal,
    liveScope: page?.liveScope,
    page: page?.requireComplete ? page : undefined,
  });
  signal?.throwIfAborted();
  const local = page?.cursors ? [] : ctx.resources.listResources(query);
  const entries: ResourceLinkCandidate[] = [
    ...(query.trim() ? local : ctx.commandPaletteResources.recentFirst(local))
      .filter((item) =>
        [item.searchText, item.resource.label, item.resource.shorthand, item.resource.id]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
      .map((item) => ({
        resource: item.resource,
        description: item.description,
        indicator: item.indicator,
        group: item.group,
        open: item.activate
          ? async () => {
              await item.activate!(item.resource);
            }
          : undefined,
      })),
    ...groups.flatMap((group) =>
      group.results.flatMap((item) =>
        item.resource
          ? [
              {
                resource: { ...item.resource, label: item.label, icon: item.resource.icon ?? item.icon },
                target: item.target,
                description:
                  item.description ?? [item.group ?? group.title, item.indicator?.label].filter(Boolean).join(" · "),
                indicator: item.indicator,
                group: item.group ?? group.title,
                open: () => item.activate(),
              },
            ]
          : [],
      ),
    ),
  ];
  const unique = new Map<string, ResourceLinkCandidate>();
  for (const entry of entries) {
    const ref = entry.resource;
    // A provider can navigate to a transient destination (for example a
    // file within a workspace) which would lose its path in a resource URI.
    if (
      (ref.type === "workspace" && ref.metadata?.workspaceFilePath) ||
      (ref.type === "project" && ref.id !== projectId)
    )
      continue;
    const canonical = linkableResource(ref, projectId);
    if (canonical && !unique.has(resourceKey(canonical)) && configuredResourceOpener(ctx, canonical))
      unique.set(resourceKey(canonical), { ...entry, resource: canonical });
  }
  const items = [...unique.values()];
  return page?.requireComplete ? items : limitResourceTypes(items, (item) => item.resource.type);
};
