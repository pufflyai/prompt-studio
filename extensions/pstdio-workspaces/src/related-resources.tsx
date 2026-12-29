import {
  defineView,
  type ExtensionContextBase,
  l10n,
  type NavigationTarget,
  type NavigationTargetPage,
  type NavigationTargetPanel,
  type ResourceListRendererRow,
  type ResourceRef,
  resourceKey,
  viewDataEvents,
} from "@pstdio/sdk/extensions";
import { List } from "@pstdio/sdk/extensions/components";
import { sessionRows } from "./query";

const opensBesideWorkspace = (target: NavigationTargetPage | NavigationTargetPanel) =>
  target.resource && (!target.region || target.region === "side");

const previewTarget = (target: NavigationTargetPage | NavigationTargetPanel, open: "preview" | "pin" = "preview") => {
  if (!opensBesideWorkspace(target)) return target;
  return { ...target, region: "side" as const, open: target.open ?? open };
};

export const relatedResourcesTitle = l10n("relatedResources.title", "Related resources");

const relatedTitle = (resource: ResourceRef, target?: NavigationTarget) => {
  const label = resource.label ?? resource.shorthand ?? resource.id;
  const status = "iconLabel" in resource && typeof resource.iconLabel === "string" ? resource.iconLabel : undefined;
  const title = status && !label.includes(status) ? `${label} · ${status}` : label;
  return target?.kind === "href" ? `↗ ${title}` : title;
};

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
    const configured = await ctx.resources.resolveOpenings(items, { includeWeb: true });
    const latest = new Map(configured.map((item) => [resourceKey(item.resource), item]));
    const fallback = items.filter((item) => !latest.get(resourceKey(item))?.target);
    if (fallback.length)
      for (const item of await ctx.resources.resolveMany(fallback, { includeWeb: true }))
        latest.set(resourceKey(item.resource), item);
    for (const related of items) {
      const resolved = latest.get(resourceKey(related));
      const resource = { ...related, ...resolved?.resource };
      rows.push({
        id: resourceKey(resource),
        title: relatedTitle(resource, resolved?.target),
        icon: resource.icon ?? "link",
        resource,
        attributes: { owner: resource.extensionId, resourceType: resource.type },
      });
    }
    cursor = nextCursor ?? undefined;
  } while (cursor);
  // A session names the workspace it runs in, without a link between the two. The project folder can hold
  // thousands, so this lists only the latest page.
  const sessions = await ctx.sessions.query({ workspaceId: workspace.id, limit: 100 });
  const listed = new Set(rows.map(({ id }) => id));
  for (const { resource, ...row } of sessionRows(sessions.items, ctx.project.id)) {
    const id = resourceKey(resource!);
    if (!listed.has(id))
      rows.push({
        id,
        title: relatedTitle(resource!, row.target),
        icon: row.icon,
        resource,
        attributes: { owner: resource!.extensionId, resourceType: resource!.type },
      });
  }
  return rows;
};

export const relatedResourcesView = defineView({
  id: "related-resources",
  title: relatedResourcesTitle,
  icon: "link",
  body: {
    kind: "composed",
    render: () => (
      <List
        refreshEvents={[
          viewDataEvents.resourceAnchorsChanged,
          viewDataEvents.resourcesChanged,
          viewDataEvents.sessionsChanged,
        ]}
        hideToolbar
        query={async (ctx, { renderer }) => {
          const rows = await queryWorkspaceResources(ctx, renderer.resource);
          const types = new Set(rows.flatMap(({ resource }) => (resource ? [resource.type] : [])));
          const options = [...types].map((value) => {
            const words = value.replace(/[-_]+/g, " ").replace(/^[a-z]{2} /, (word) => word.toUpperCase());
            const label = words.charAt(0).toUpperCase() + words.slice(1);
            return { value, label: label.endsWith("s") ? label : `${label}s` };
          });
          return {
            rows,
            attributes: [
              {
                id: "resourceType",
                label: l10n("relatedResources.type", "Resource type"),
                groupable: true,
                type: { kind: "enum", options },
              },
              {
                id: "owner",
                label: l10n("relatedResources.owner", "Owner"),
                displayable: true,
                type: { kind: "string" },
              },
            ],
          };
        }}
        onRowActivate={async (ctx, { row }) => {
          if (!row.resource) return;
          const [configured] = await ctx.resources.resolveOpenings([row.resource], { includeWeb: true });
          const target =
            configured?.target ?? (await ctx.resources.resolveMany([row.resource], { includeWeb: true }))[0]?.target;
          if (!target) throw new Error("This related resource is unavailable.");
          if (target.kind === "compound") {
            // The Side tray has one unpinned preview. Retain the results of a multi-resource opener.
            const previews = target.targets.filter((item) => opensBesideWorkspace(item) && item.open !== "pin");
            const open = previews.length > 1 ? "pin" : "preview";
            ctx.navigation.open({ ...target, targets: target.targets.map((item) => previewTarget(item, open)) });
          } else {
            ctx.navigation.open(target.kind === "page" || target.kind === "panel" ? previewTarget(target) : target);
          }
        }}
        defaultSettings={{ columnGrouping: "resourceType", displayProperties: ["owner"], showChildren: false }}
      />
    ),
  },
});
