import {
  type CollectionBadgeItem,
  type ExtensionResourcesApi,
  type LinkedResourceResolution,
  type ResourceRef,
  resourceKey,
} from "@pstdio/sdk/extensions";
import { resourceLinkTarget } from "./resource-link-target";
import { ticketPageTarget } from "./ticket-page-target";
import { readTicketRelationships } from "./ticket-relationships";
import type { StoredTicketReviewLink } from "./types";

// Keep the saved display preference identity while broadening it to every resource kind.
export const TICKET_LINKED_RESOURCES_ATTRIBUTE = "workspace";
export const TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE = "linkedResourceItems";
export type TicketLinkedResourceLookup = Map<string, CollectionBadgeItem[]>;

const badgeLabel = (resource: ResourceRef, saved: ResourceRef) =>
  [resource.label, resource.shorthand, saved.label, saved.shorthand].find((label) => label?.trim());

const badgeItem = (
  saved: ResourceRef,
  resolved: LinkedResourceResolution | undefined,
): CollectionBadgeItem | undefined => {
  const resource = resolved?.resource ?? saved;
  const label = badgeLabel(resource, saved);
  // A resource with no stored or resolved label has only an opaque id. Hiding its
  // badge keeps raw ids out of ticket cards while labeled entries stay recognizable.
  if (!label) return undefined;
  const available = Boolean(resolved?.target);
  return {
    id: resourceKey(saved),
    label,
    icon: available ? resource.icon : "circle-alert",
    tooltip: `${resource.extensionId ?? "pstdio"} · ${label}${available ? "" : " · Unavailable"}`,
    ...(resolved?.target ? { action: resourceLinkTarget(resolved.target), resource } : {}),
  } satisfies CollectionBadgeItem;
};

export const appendLegacyPullRequestBadges = (
  items: CollectionBadgeItem[],
  links: StoredTicketReviewLink[],
  projectId: string,
) => {
  const saved = new Set(items.map(({ id }) => id));
  const badges = [...items];
  for (const link of links) {
    if (badges.length >= 8) break;
    if (link.provider !== "github" || link.kind !== "pull_request") continue;
    const url = URL.parse(link.url);
    if (
      !url ||
      url.hostname !== "github.com" ||
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    )
      continue;
    const match = /^\/([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+)\/pull\/(\d+)(?:\/.*)?$/.exec(url.pathname);
    const number = Number(match?.[3]);
    if (!match || !Number.isSafeInteger(number) || number < 1) continue;
    const href = `https://github.com/${match[1].toLowerCase()}/${match[2].toLowerCase()}/pull/${number}`;
    const id = resourceKey({ extensionId: "pstdio.github", projectId, type: "pull-request", id: href });
    if (saved.has(id)) continue;
    saved.add(id);
    badges.push({
      id,
      label: `#${number}`,
      icon: "git-pull-request",
      tooltip: href,
      action: { kind: "href", href },
    });
  }
  return badges;
};

export const loadTicketLinkedResources = async (
  resources: ExtensionResourcesApi,
  tickets: ResourceRef[],
): Promise<TicketLinkedResourceLookup> => {
  return ticketRelationshipBadges(await readTicketRelationships(resources, tickets));
};
export const ticketRelationshipBadges = (
  relationships: Awaited<ReturnType<typeof readTicketRelationships>>,
): TicketLinkedResourceLookup =>
  new Map(
    relationships.map(({ ticket, more, related }) => [
      ticket.id,
      related
        .map(({ ref, resolution }) => badgeItem(ref, resolution))
        .filter((item): item is CollectionBadgeItem => item !== undefined)
        .concat(
          more
            ? [
                {
                  id: "linked-resources-more",
                  label: "…",
                  icon: "ellipsis",
                  tooltip: "More linked resources",
                  action: resourceLinkTarget(ticketPageTarget(ticket)),
                },
              ]
            : [],
        ),
    ]),
  );

export const readTicketLinkedResourcePage = async (
  resources: ExtensionResourcesApi,
  ticket: ResourceRef,
  cursor?: string,
) => {
  const page = await resources.queryRelated({
    resources: [ticket],
    direction: "both",
    excludeKinds: ["workspace", "session"],
    limit: 100,
    cursor,
  });
  const resolved = new Map(
    (await resources.resolveOpenings(page.items, { includeWeb: true })).map((item) => [
      resourceKey(item.resource),
      item,
    ]),
  );
  return {
    items: page.items
      .map((ref) => {
        const resolution = resolved.get(resourceKey(ref));
        const item = badgeItem(ref, resolution);
        // Trees retain labeled unavailable resources as disabled rows; card badges
        // deliberately omit the identity to prevent an activation fallback.
        return item ? { ...item, resource: resolution?.resource ?? ref } : undefined;
      })
      .filter((item) => item !== undefined),
    nextCursor: page.nextCursor ?? undefined,
  };
};
