import type { TreeNode, TreeViewSection } from "../../model";
import { type ResourcePreviewChanges, resolveResourcePreview } from "../../model/registries/resources/resource-preview";

export const previewTreeResources = (
  sections: TreeViewSection[],
  childrenByNodeId: Record<string, TreeNode[]>,
  changes: ResourcePreviewChanges,
) => {
  // Selection changes do not change tree data. Keep the snapshot so the renderer
  // can reuse its adapted rows instead of rebuilding every saved session.
  if (changes.size === 0 && Object.keys(childrenByNodeId).length === 0) return sections;
  // A pending change, such as an optimistic rename, touches only its own rows. The others keep their nodes, so the
  // renderer skips them.
  const previewNode = (node: TreeNode): TreeNode | undefined => {
    const resource = node.resource ? resolveResourcePreview(node.resource, changes) : undefined;
    if (node.resource && !resource) return undefined;
    const loaded = childrenByNodeId[node.id] ?? node.children;
    const children = loaded && previewNodes(loaded);
    if (resource === node.resource && children === node.children) return node;
    return {
      ...node,
      label: resource && resource !== node.resource ? (resource.label ?? node.label) : node.label,
      ...(resource ? { resource } : {}),
      ...(children ? { children } : {}),
    };
  };
  const previewNodes = (nodes: TreeNode[]): TreeNode[] => {
    const next = nodes.flatMap((node) => previewNode(node) ?? []);
    return next.length === nodes.length && next.every((node, index) => node === nodes[index]) ? nodes : next;
  };
  return sections.map((section) => {
    const nodes = previewNodes(section.nodes);
    return nodes === section.nodes ? section : { ...section, nodes };
  });
};
