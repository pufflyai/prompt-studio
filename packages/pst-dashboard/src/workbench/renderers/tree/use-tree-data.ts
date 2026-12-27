import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkbenchPanelInstance } from "../../model";
import { getWorkbenchRenderers, type ResourceRef, type TreeNode, type WorkbenchCore } from "../../model";
import { treeStateKey } from "../../model/registries/renderers/tree-state-scope";
import { getRendererReadCache } from "../../model/registries/views/renderer-read-registry";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { useSharedEqualValue } from "../share-equal-value";
import { previewTreeResources } from "./tree-resource-preview";
import { expandDefaultTreeSections } from "./tree-view-load";
import { canMoveTreeNode, createMoveTreeNode } from "./tree-view-move";
import { useTreeMovement } from "./use-tree-movement";
import { useTreePages } from "./use-tree-pages";
import { useTreeRead } from "./use-tree-read";
import { useTreeResourceRefresh } from "./use-tree-resource-refresh";

// One empty map for every render: the adapter reads children from the nodes themselves.
const NO_CHILDREN: Record<string, TreeNode[]> = {};

interface TreeDataOptions {
  resource?: ResourceRef;
  viewId?: string;
  filter?: string;
  ownerKey?: string;
  onMoveError?: (error: unknown) => void;
  placement?: WorkbenchPanelInstance;
  stateScope?: string;
  noticeTitle?: string;
  enabled?: boolean;
}

export const useTreeData = (workbench: WorkbenchCore, treeViewId: string, options: TreeDataOptions = {}) => {
  const {
    resource,
    viewId,
    filter,
    ownerKey = JSON.stringify(["tree", treeViewId, viewId]),
    onMoveError,
    placement,
    stateScope,
    noticeTitle,
    enabled = true,
  } = options;
  const {
    read,
    structure,
    groupScope,
    queryKey,
    queryScope,
    refreshKey,
    childrenKey,
    changes,
    navigationRegistrations,
    pageParams,
  } = useTreeRead(
    workbench,
    treeViewId,
    resource,
    viewId,
    filter,
    ownerKey,
    placement,
    enabled,
    stateScope,
    noticeTitle,
  );
  // Only the mounted renderer initializes expansion; presence observers share its finite read.
  useEffect(() => {
    if (enabled) return expandDefaultTreeSections(getWorkbenchRenderers(workbench), treeViewId, stateScope);
  }, [workbench, treeViewId, stateScope, enabled]);
  const loaded = {
    body: read.loading && !read.value?.body.length ? structure.body : (read.value?.body ?? []),
    header: read.value?.header ?? structure.header,
    footer: read.value?.footer ?? structure.footer,
    children: read.value?.children ?? {},
  };
  // The renderer's structure, cached reads, and each load step return new objects even when nothing changed.
  // Parts equal to the tree on screen keep their objects, so React Compiler skips the rows whose data did not
  // change instead of rebuilding every row on each step.
  // Rows keep the objects their renderer registered sources for, so a re-registered renderer or navigation
  // contribution starts over, like a new query.
  const tree = useSharedEqualValue(loaded, [
    queryKey,
    getWorkbenchRenderers(workbench).getTreeRenderer(treeViewId),
    navigationRegistrations,
  ]);
  const stableGroupScope = useSharedEqualValue(groupScope, [queryKey, navigationRegistrations]);
  const pages = useTreePages(
    workbench,
    {
      queryScope,
      sourceId: treeViewId,
      queryKey: JSON.stringify([queryKey, refreshKey]),
      queryEvents: getWorkbenchRenderers(workbench).getTreeRenderer(treeViewId)?.queryEvents,
    },
    queryKey,
    tree,
    read.value,
    read.loading,
    getWorkbenchRenderers(workbench).getTreeState(treeViewId, stateScope),
  );
  useLayoutEffect(() => {
    const trees = getWorkbenchRenderers(workbench);
    if (enabled && trees.getTreeRenderer(treeViewId))
      trees.expandSections(
        treeViewId,
        [...pages.header, ...pages.body, ...pages.footer]
          .filter((section) => section.defaultExpanded)
          .map((section) => section.id),
        stateScope,
      );
  }, [workbench, treeViewId, pages.header, pages.body, pages.footer, stateScope, enabled]);
  const loadChildren = (id: string, retry = true) => {
    if (!enabled) return;
    void pages
      .loadChildren(
        id,
        (current, signal) =>
          getWorkbenchRenderers(workbench).getChildren(treeViewId, current, {
            resource,
            stateScope,
            viewId,
            filter,
            pageParams,
            signal,
          }),
        retry,
      )
      .catch((error) => reportUserActionError(workbench, "Load folder", error));
  };
  // A route refresh replaces the page owner even if the visible tree stays the same.
  // Keep the command stable for row adaptation and dispatch to the latest committed owner.
  const currentLoader = useRef(loadChildren);
  useLayoutEffect(() => {
    currentLoader.current = loadChildren;
  });
  const [loadNode] = useState(() => (node: TreeNode) => currentLoader.current(node.id));
  const treeState = useWorkbenchStore(
    getWorkbenchRenderers(workbench).treeStore,
    (state) => state.statesByTreeId[treeStateKey(treeViewId, stateScope)],
  );
  useEffect(() => {
    for (const id of treeState?.expandedNodeIds ?? []) loadChildren(id, false);
  });
  useTreeResourceRefresh(workbench, pages, read.retry, read.refreshInBackground, read.isReading, enabled);
  const renderer = getWorkbenchRenderers(workbench).getTreeRenderer(treeViewId);
  const movement = useTreeMovement({
    workbench,
    projectId: queryScope?.projectId,
    scope: childrenKey,
    body: pages.body,
    revision: read.request,
    childrenByNodeId: NO_CHILDREN,
    canMove: (sourceId, targetId) =>
      canMoveTreeNode({ sections: pages.body, childrenByNodeId: NO_CHILDREN }, sourceId, targetId),
    persist: renderer
      ? createMoveTreeNode({
          workbench,
          renderer,
          resource,
          viewId,
          sections: pages.body,
          childrenByNodeId: NO_CHILDREN,
          throwErrors: true,
        })
      : undefined,
    onError: onMoveError,
    read: {
      key: childrenKey,
      refresh: (signal) =>
        getRendererReadCache(workbench.views.reads).refreshRequired(
          { queryScope, sourceId: treeViewId, queryKey: childrenKey },
          signal,
        ),
    },
  });
  // Moves depend on the latest read and operation state. Retain the event
  // handler across selection changes without retaining a previous move target.
  const currentMove = useRef(movement.moveNode);
  useLayoutEffect(() => {
    currentMove.current = movement.moveNode;
  });
  const [move] = useState(
    () =>
      (...args: Parameters<NonNullable<typeof movement.moveNode>>) =>
        currentMove.current?.(...args),
  );
  return {
    moveNode: movement.moveNode && move,
    body: previewTreeResources(movement.body, movement.childrenByNodeId, changes),
    header: pages.header,
    footer: pages.footer,
    groupScope: stableGroupScope,
    childrenByNodeId: NO_CHILDREN,
    loadChildren: loadNode,
    error: read.error ?? null,
    loading: read.loading,
    retry: read.retry,
  };
};
