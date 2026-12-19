import type { TreeAction, TreeNode, TreeViewSection } from "../renderers/tree-renderer-types";
import { setNavigationTreeNodeSource, setNavigationTreeSectionResource } from "./navigation-tree-node-source";
import { projectNavigationTreePage } from "./navigation-tree-pages";
import type {
  NavigationTreeContext,
  NavigationTreeContribution,
  NavigationTreeOwner,
  NavigationTreeSlot,
} from "./navigation-tree-types";

// The owner's top-level section. Extensions add ungrouped entries here and use a labeled section for a named group.
export const navigationRootSectionId = "navigation.root";
// Each slot keeps its own root, so pinned header and footer rows never share a section id with the body.
export const navigationSlotRootSectionId = (slot: NavigationTreeSlot = "content") =>
  slot === "content" ? navigationRootSectionId : `navigation.${slot}`;

export const ownerId = (owner: NavigationTreeOwner) => `${owner.kind}:${owner.extensionId}:${owner.id}`;

export const scopedId = (scope: string | undefined, id: string) => (scope ? `${scope}:${id}` : id);

const projectActions = (actions: TreeAction[] | undefined, scope: string | undefined) => {
  if (!scope) return actions;
  return actions?.map((action) => {
    const input = action.inlineInput;
    if (!input?.nodeId) return action;
    return { ...action, inlineInput: { ...input, nodeId: scopedId(scope, input.nodeId) } };
  });
};

export const createNavigationTreeProjection = (
  registryToken: object,
  assertCurrent: (contribution: NavigationTreeContribution) => void,
) => {
  // Every read projects the whole tree again, such as the session list after one session changes. A node its
  // renderer kept from the previous read keeps its projection too, so the tree skips rendering that row.
  const projections = new WeakMap<
    TreeNode,
    {
      contribution: NavigationTreeContribution;
      moveScope: string;
      resource: NavigationTreeContext["resource"];
      projectId: NavigationTreeContext["projectId"];
      projected: TreeNode;
    }
  >();
  const projectNode = (
    node: TreeNode,
    contribution: NavigationTreeContribution,
    moveScope: string,
    context: NavigationTreeContext,
  ): TreeNode => {
    const children = node.children?.map((child) => projectNode(child, contribution, moveScope, context));
    const previous = projections.get(node);
    if (
      previous &&
      previous.contribution === contribution &&
      previous.moveScope === moveScope &&
      previous.resource === context.resource &&
      previous.projectId === context.projectId &&
      previous.projected.children?.length === children?.length &&
      (children ?? []).every((child, index) => child === previous.projected.children?.[index])
    )
      return previous.projected;
    const projected: TreeNode = {
      ...node,
      id: scopedId(contribution.idScope, node.id),
      actions: projectActions(node.actions, contribution.idScope),
      contextMenuActions: projectActions(node.contextMenuActions, contribution.idScope),
      moveScope,
      // Mode rows are navigation links users may hide and arrange; page-owned level rows are data such as notes
      // or sessions, which keep the order their owner gives them unless a row opts in.
      canHide: node.canHide ?? contribution.owner.kind === "mode",
      canReorder: node.canReorder ?? contribution.owner.kind === "mode",
      children,
      nextPage: projectNavigationTreePage(
        node.nextPage,
        (child) => projectNode(child, contribution, moveScope, context),
        () => assertCurrent(contribution),
      ),
    };
    setNavigationTreeNodeSource(projected, {
      contribution,
      node,
      resource: context.resource,
      projectId: context.projectId,
      registryToken,
    });
    projections.set(node, {
      contribution,
      moveScope,
      resource: context.resource,
      projectId: context.projectId,
      projected,
    });
    return projected;
  };

  const projectSection = (
    section: TreeViewSection,
    contribution: NavigationTreeContribution,
    owner: NavigationTreeOwner,
    context: NavigationTreeContext,
  ): TreeViewSection => {
    const projected: TreeViewSection = {
      ...section,
      id:
        contribution.sourceExtensionId !== owner.extensionId && !section.label
          ? navigationSlotRootSectionId(contribution.slot)
          : scopedId(contribution.idScope, section.id),
      actions: projectActions(section.actions, contribution.idScope),
      moveScope: ownerId(owner),
      canHide: section.canHide ?? true,
      canReorder: section.canReorder ?? true,
      nodes: section.nodes.map((node) => projectNode(node, contribution, ownerId(owner), context)),
      nextPage: projectNavigationTreePage(
        section.nextPage,
        (node) => projectNode(node, contribution, ownerId(owner), context),
        () => assertCurrent(contribution),
      ),
    };
    setNavigationTreeSectionResource(projected, context.resource);
    return projected;
  };

  return { projectNode, projectSection };
};
