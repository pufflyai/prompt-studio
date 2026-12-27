import { resourceKey } from "@pstdio/sdk/extensions";
import { useEffect } from "react";
import type { TreeNode, WorkbenchCore } from "../../model";
import { getNavigationTreeNodeSource } from "../../model/registries/navigation/navigation-tree-node-source";
import { hasLiveStatus, useLiveResourceRefresh } from "../../shell/shared/use-live-resource-refresh";
import type { LoadedTreeData } from "./tree-view-load";

// A composed sidebar retains a separate snapshot per contributing tree. Refresh
// that view so its normal invalidation also reaches the composed presentation.
const liveSources = (tree: LoadedTreeData) => {
  const sources = new Set<string | undefined>();
  const visit = (node: TreeNode) => {
    if (hasLiveStatus(node.resource)) sources.add(getNavigationTreeNodeSource(node)?.contribution.viewId);
    node.children?.forEach(visit);
  };
  for (const section of [...tree.body, ...tree.header, ...tree.footer]) section.nodes.forEach(visit);
  return sources;
};

export const useTreeResourceRefresh = (
  workbench: WorkbenchCore,
  tree: LoadedTreeData,
  refresh: () => Promise<void>,
  refreshInBackground: () => Promise<void> | undefined,
  isReading: () => boolean,
  enabled: boolean,
) => {
  const sources = liveSources(tree);
  useLiveResourceRefresh(enabled && sources.size > 0, () => {
    if (isReading()) return;
    for (const id of sources) {
      if (id && workbench.views.getView(id)) workbench.views.refreshView(id);
    }
    if (sources.has(undefined)) return refreshInBackground();
  });
  useEffect(() => {
    if (!enabled) return;
    const subscription = workbench.resources.preview.subscribeRefresh(async (resource) => {
      const contains = (nodes: TreeNode[]): boolean =>
        nodes.some(
          (node) =>
            (node.resource && resourceKey(node.resource) === resourceKey(resource)) || contains(node.children ?? []),
        );
      if ([...tree.body, ...tree.header, ...tree.footer].some((section) => contains(section.nodes))) await refresh();
    });
    return () => subscription.dispose();
  }, [workbench, tree, refresh, enabled]);
};
