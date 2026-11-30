import type { TreeListGroup, TreeListSection } from "@pstdio/ui";
import type { TreeGroupScope } from "../../../core/registries/renderers/tree-renderer-types";

export const activeTreeGroupLayout = (
  sections: TreeListSection[],
  groups: TreeListGroup[],
  nodeOrderBySection: Record<string, string[]>,
  groupScope?: TreeGroupScope,
) => {
  const scopes = new Set(
    groupScope ? [groupScope.active] : [undefined, ...sections.map((section) => section.moveScope)],
  );
  const activeGroups: TreeListGroup[] = [];
  const inactiveGroupScopes = new Map<string, string | undefined>();
  for (const group of groups) {
    const moveScope = group.moveScope ?? groupScope?.root;
    if (scopes.has(moveScope)) activeGroups.push(moveScope === group.moveScope ? group : { ...group, moveScope });
    else inactiveGroupScopes.set(group.id, moveScope);
  }

  const groupOrders = new Map(activeGroups.map(({ id }) => [id, nodeOrderBySection[id] ?? []]));
  if (groupScope && inactiveGroupScopes.size > 0) {
    const nodeScopes = new Map(
      sections.flatMap(({ nodes }) => nodes.map(({ id, moveScope }) => [id, moveScope] as const)),
    );
    // Keep enclosing group placements as loose rows. Slot filtering keeps body rows local,
    // and rows in pinned slots carry through without the enclosing group's heading.
    for (const [id, moveScope] of inactiveGroupScopes) {
      const nodeIds = nodeOrderBySection[id]?.filter((nodeId) => nodeScopes.get(nodeId) === moveScope);
      if (nodeIds?.length) groupOrders.set(id, nodeIds);
    }
  }

  // A pinned row reordered in a subnav can also belong to a group in its original level.
  // Give its group placement precedence over stale ordering in its old section.
  const groupedNodeIds = new Set(groupScope ? [...groupOrders.values()].flat() : []);
  const activeNodeOrder = Object.fromEntries(
    Object.entries(nodeOrderBySection).flatMap(([id, nodeIds]) => {
      const groupOrder = groupOrders.get(id);
      if (groupOrder) return [[id, groupOrder]];
      if (inactiveGroupScopes.has(id)) return [];
      return [[id, groupedNodeIds.size > 0 ? nodeIds.filter((nodeId) => !groupedNodeIds.has(nodeId)) : nodeIds]];
    }),
  );
  return { groups: activeGroups, nodeOrderBySection: activeNodeOrder };
};

export const mergeLevelSectionOrder = (previous: string[], current: string[]) => {
  const currentIds = new Set(current);
  let next = 0;
  // Keep placements for sections from other levels when saving a visible level's order.
  return [...previous.map((id) => (currentIds.has(id) ? current[next++]! : id)), ...current.slice(next)];
};
