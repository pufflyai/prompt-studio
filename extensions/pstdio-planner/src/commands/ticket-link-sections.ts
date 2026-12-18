import {
  type CollectionBadgeItem,
  l10n,
  type ResourceRef,
  resourceKey,
  type TreeNode,
  type TreeViewSection,
} from "@pstdio/sdk/extensions";
import { createTicketParentLookup, ticketDisplayTitle } from "../data/mappers";
import { resourceLinkTarget } from "../data/resource-link-target";
import { normalizeTicketDependencies } from "../data/ticket-dependencies";
import { ticketPageTarget } from "../data/ticket-page-target";
import { ticketResourceReference } from "../data/ticket-resource-hierarchy";
import type { TicketSummary } from "../data/ticket-summary";
import type { Ticket } from "../data/types";

export const ticketRelationshipSections = (
  ticket: Ticket,
  tickets: TicketSummary[],
  extensionId = "pstdio.planner",
  requiredBy?: TicketSummary[],
  nextCursor?: string,
  dependencyPage?: { tickets: TicketSummary[]; nextCursor?: string },
) => {
  const lookup = createTicketParentLookup(tickets);
  const byReference = new Map(
    tickets.flatMap((item) => [
      [item.id, item],
      [item.shorthand, item],
    ]),
  );
  const dependencies = normalizeTicketDependencies(ticket.dependsOn);
  const groups = [
    { id: "parent", label: l10n("ticketDetail.parent", "Parent"), refs: ticket.parentId ? [ticket.parentId] : [] },
    {
      id: "depends-on",
      label: l10n("ticketDetail.dependsOn", "Depends on"),
      refs: dependencyPage?.tickets.map(({ id }) => id) ?? dependencies,
    },
    {
      id: "required-by",
      label: l10n("navigation.requiredBy", "Required by"),
      refs: (
        requiredBy ??
        tickets.filter(
          (item) =>
            !item.archived &&
            normalizeTicketDependencies(item.dependsOn).some((ref) => ref === ticket.id || ref === ticket.shorthand),
        )
      ).map((item) => item.id),
    },
  ];
  return groups.flatMap(({ refs, ...group }): TreeViewSection[] => {
    const nodes = refs.flatMap((ref) => {
      const related = byReference.get(ref);
      if (!related) return [];
      const resource = ticketResourceReference(related, lookup, extensionId);
      return [
        {
          id: `${group.id}:${related.id}`,
          label: ticketDisplayTitle(related),
          icon: "component",
          resource,
          target: resourceLinkTarget(ticketPageTarget(resource, extensionId)),
        },
      ];
    });
    let cursor: string | undefined;
    if (group.id === "required-by") cursor = nextCursor;
    if (group.id === "depends-on") cursor = dependencyPage?.nextCursor;
    return nodes.length || cursor
      ? [{ ...group, collapsible: true, nodes, ...(cursor ? { nextCursor: cursor } : {}) }]
      : [];
  });
};

// Resource anchors are queried in both directions. Merge them with the ticket's
// domain links so the same session or workspace appears once regardless of who linked it.
export const mergeTicketLinkSections = (
  sections: (TreeViewSection & { resourceType?: string })[],
  links: CollectionBadgeItem[],
  projectId?: string,
  extensionId = "pstdio.planner",
) => {
  const key = (resource: ResourceRef) =>
    resourceKey({
      ...resource,
      projectId: resource.projectId ?? projectId,
      extensionId: resource.extensionId ?? (resource.type === "ticket" ? extensionId : "pstdio"),
    });
  const byType = new Map(
    sections.flatMap(({ id, resourceType }) => (resourceType ? [[resourceType, id] as const] : [])),
  );
  const groups = new Map(
    sections.map(({ resourceType: _, ...section }) => [
      section.id,
      {
        ...section,
        nodes: section.nodes.filter((node) => node.rowVariant !== "empty-state"),
      },
    ]),
  );
  const visible = new Set(
    [...groups.values()].flatMap((section) =>
      section.nodes.map((node) => (node.resource ? key(node.resource) : node.id)),
    ),
  );
  for (const item of links) {
    const resource = item.resource;
    if (!resource || visible.has(key(resource))) continue;
    const group = ticketLinkGroup(resource);
    const section = groups.get(byType.get(resource.type) ?? group.id) ?? { ...group, collapsible: true, nodes: [] };
    section.nodes.push({
      id: `link:${item.id}`,
      label: item.label,
      icon: item.icon,
      resource,
      target: item.action && resourceLinkTarget(item.action),
      disabled: !item.action,
      tooltip: item.tooltip,
    });
    groups.set(section.id, section);
    visible.add(key(resource));
  }
  const ticketNode = groups.get("ticket")?.nodes[0];
  if (ticketNode)
    ticketNode.contextMenuActions = [
      ...(ticketNode.contextMenuActions ?? []),
      ...[...groups.values()]
        .filter((section) => section.nodes.length === 0)
        .flatMap((section) => section.actions ?? []),
    ];
  return [...groups.values()].filter((section) => section.nodes.length > 0 || section.nextCursor);
};

export const ticketLinkGroup = ({ type }: ResourceRef) => {
  const words = type.replace(/[-_]+/g, " ").replace(/^[a-z]{2} /, (word) => word.toUpperCase());
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  const key = type.replace(/[-_]+([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return { id: `resource-type:${type}`, label: l10n(`navigation.${key}s`, label.endsWith("s") ? label : `${label}s`) };
};

export const ticketLinkTypeNodes = (sections: TreeViewSection[]): TreeNode[] =>
  sections
    .filter((section) => section.id.startsWith("resource-type:"))
    .map((section) => ({
      id: section.id,
      label: section.label ?? "",
      collapsible: true,
      defaultExpanded: true,
      children: section.nodes,
    }));
