import {
  getWorkbenchRenderers,
  type NavigationTarget,
  type TreeNode,
  type TreeViewSection,
  type WorkbenchCore,
} from "../../model";
import { findNodeInSections } from "./tree-list-adapter";

export const shouldSelectTreeNodeForNavigationTarget = (target: NavigationTarget) => {
  const items = target.kind === "compound" ? target.targets : [target];
  return items.some((item) => item.kind === "page" || item.kind === "panel");
};

export const createToggleTreeSection =
  (workbench: WorkbenchCore, treeViewId: string, stateScope?: string) => (sectionId: string) => {
    const trees = getWorkbenchRenderers(workbench);
    const expandedIds = trees.getTreeState(treeViewId, stateScope).expandedSectionIds;
    trees.setSectionExpanded(treeViewId, sectionId, !expandedIds.includes(sectionId), stateScope);
  };

interface ToggleTreeNodeContext {
  workbench: WorkbenchCore;
  treeViewId: string;
  stateScope?: string;
  body: TreeViewSection[];
  header: TreeViewSection[];
  footer: TreeViewSection[];
  childrenByNodeId: Record<string, TreeNode[]>;
  loadChildren(node: TreeNode): void;
}

export const createToggleTreeNode = (context: ToggleTreeNodeContext) => (nodeId: string) => {
  const node =
    findNodeInSections(context.body, nodeId, context.childrenByNodeId) ??
    findNodeInSections([...context.header, ...context.footer], nodeId, context.childrenByNodeId);
  if (!node) return;

  const trees = getWorkbenchRenderers(context.workbench);
  const expanded = trees.getTreeState(context.treeViewId, context.stateScope).expandedNodeIds.includes(nodeId);
  trees.setNodeExpanded(context.treeViewId, nodeId, !expanded, context.stateScope);
  if (expanded) return;

  context.loadChildren(node);
};
