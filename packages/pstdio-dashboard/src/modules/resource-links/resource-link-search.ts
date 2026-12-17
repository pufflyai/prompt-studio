import { resourceKey } from "@pstdio/sdk/extensions";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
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
  const groups = await ctx.commandPaletteResources.queryProviders({ query, limit: 25, signal, page });
  signal?.throwIfAborted();
  const entries: ResourceLinkCandidate[] = [
    ...(page?.cursors ? [] : ctx.resources.listResources(query))
      .filter((item) =>
        [item.searchText, item.resource.label, item.resource.shorthand, item.resource.id]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
      .slice(0, 25)
      .map((item) => ({
        resource: item.resource,
        description: item.description,
        group: item.group,
        open: item.activate
          ? async () => {
              await item.activate!(item.resource);
            }
          : undefined,
      })),
    ...groups.flatMap((group) =>
      group.results.slice(0, 25).flatMap((item) =>
        item.resource
          ? [
              {
                resource: { ...item.resource, label: item.label, icon: item.resource.icon ?? item.icon },
                description: item.group ?? group.title,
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
    const canonical = linkableResource(entry.resource, projectId);
    if (canonical) unique.set(resourceKey(canonical), { ...entry, resource: canonical });
  }
  return [...unique.values()];
};
