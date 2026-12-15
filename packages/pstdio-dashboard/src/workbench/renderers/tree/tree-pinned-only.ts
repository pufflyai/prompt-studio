import type { TreeListNode, TreeListSection } from "@pstdio/ui";
import type { TreeViewSection } from "../../model";
import { useSharedEqualValue } from "../share-equal-value";

export const pinnedOnlyNodeIds = (sections: readonly TreeViewSection[]) =>
  new Set(sections.flatMap((section) => section.nodes.filter((node) => node.pinnedOnly).map((node) => node.id)));

// Pinned-only rows render where users pinned them (header or footer), never in the body.
export const withoutPinnedOnlyRows = (sections: TreeListSection[], ids: ReadonlySet<string>) => {
  if (ids.size === 0) return sections;
  return sections.flatMap((section) => {
    const nodes = section.nodes.filter((node) => !ids.has(node.id));
    if (nodes.length === section.nodes.length) return [section];
    return nodes.length > 0 || section.pagination ? [{ ...section, nodes }] : [];
  });
};

const containsNode = (nodes: TreeListNode[], id: string): boolean =>
  nodes.some((node) => node.id === id || (node.children && containsNode(node.children, id)));

// Body navigation should not invalidate the pinned header and footer.
export const pinnedSelection = (sections: TreeListSection[], active: string | string[] | undefined) => {
  if (!active || !sections.length) return undefined;
  const includes = (id: string) => sections.some((section) => containsNode(section.nodes, id));
  if (typeof active === "string") return includes(active) ? active : undefined;
  const selection = active.filter(includes);
  return selection.length ? selection : undefined;
};

// Expansion in the scrollable body must not change the pinned lists' inputs.
export const usePinnedTreeState = (
  sections: TreeListSection[],
  active: string | string[] | undefined,
  expansion: { expandedNodeIds: string[]; expandedSectionIds: string[] },
) =>
  useSharedEqualValue(
    {
      activeNodeId: pinnedSelection(sections, active),
      expandedNodeIds: expansion.expandedNodeIds.filter((id) =>
        sections.some((section) => containsNode(section.nodes, id)),
      ),
      expandedSectionIds: expansion.expandedSectionIds.filter((id) => sections.some((section) => section.id === id)),
    },
    [sections],
  );
