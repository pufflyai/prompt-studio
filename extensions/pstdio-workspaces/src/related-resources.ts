import {
  defineView,
  type ExtensionContextBase,
  l10n,
  type NavigationTargetPage,
  type NavigationTargetPanel,
  type ResourceListRendererRow,
  type ResourceRef,
  resourceKey,
  viewDataEvents,
} from "@pstdio/sdk/extensions";

const opensBesideWorkspace = (target: NavigationTargetPage | NavigationTargetPanel) =>
  target.resource && (!target.region || target.region === "side");

const previewTarget = (target: NavigationTargetPage | NavigationTargetPanel, open: "preview" | "pin" = "preview") => {
  if (!opensBesideWorkspace(target)) return target;
  return { ...target, region: "side" as const, open: target.open ?? open };
};

export const relatedResourcesTitle = l10n("relatedResources.title", "Related resources");

export const queryWorkspaceResources = async (ctx: ExtensionContextBase, workspace?: ResourceRef) => {
  const rows: ResourceListRendererRow[] = [];
  if (!workspace) return rows;
  let cursor: string | undefined;
  do {
    const { items, nextCursor } = await ctx.resources.queryRelated({
      resources: [workspace],
      direction: "both",
      limit: 100,
      cursor,
    });
    const details = await ctx.resources.resolveMany(items);
    const latest = new Map(details.map(({ resource }) => [resourceKey(resource), resource]));
    for (const related of items) {
      const resource = { ...related, ...latest.get(resourceKey(related)) };
      rows.push({
        id: resourceKey(resource),
        title: resource.label ?? resource.shorthand ?? resource.id,
        icon: resource.icon ?? "link",
        resource,
        attributes: { owner: resource.extensionId },
      });
    }
    cursor = nextCursor ?? undefined;
  } while (cursor);
  return rows;
};

export const relatedResourcesView = defineView({
  id: "related-resources",
  title: relatedResourcesTitle,
  icon: "link",
  body: {
    kind: "resourceList",
    refreshEvents: [viewDataEvents.resourceAnchorsChanged, viewDataEvents.resourcesChanged],
    hideToolbar: true,
    async query(ctx, { renderer }) {
      return {
        rows: await queryWorkspaceResources(ctx, renderer.resource),
        attributes: [
          { id: "owner", label: l10n("relatedResources.owner", "Owner"), displayable: true, type: { kind: "string" } },
        ],
      };
    },
    async onRowActivate(ctx, { row }) {
      if (!row.resource) return;
      const [configured] = await ctx.resources.resolveOpenings([row.resource]);
      const target = configured?.target ?? (await ctx.resources.resolveMany([row.resource]))[0]?.target;
      if (!target) throw new Error("This related resource is unavailable.");
      if (target.kind === "compound") {
        // The Side tray has one unpinned preview. Retain the results of a multi-resource opener.
        const previews = target.targets.filter((item) => opensBesideWorkspace(item) && item.open !== "pin");
        const open = previews.length > 1 ? "pin" : "preview";
        ctx.navigation.open({ ...target, targets: target.targets.map((item) => previewTarget(item, open)) });
      } else {
        ctx.navigation.open(target.kind === "page" || target.kind === "panel" ? previewTarget(target) : target);
      }
    },
    defaultSettings: { displayProperties: ["owner"], showChildren: false },
  },
});
