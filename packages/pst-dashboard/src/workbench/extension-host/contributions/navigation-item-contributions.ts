import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { NavigationTarget as ExtensionNavigationTarget } from "@pstdio/sdk/extensions";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import { createElement } from "react";
import type {
  Disposable,
  NavigationTreeOwner,
  NavigationTreeSlot,
  TreeNode,
  TreeViewSection,
  WorkbenchModuleContext,
} from "../../model";
import { navigationSlotRootSectionId } from "../../model";
import { NavigationActivityDot } from "../../shell/resource-changes/activity-dot";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";

type NavigationItem = WorkbenchExtensionMetadata["navigationItems"][number];
type NavigationTree = WorkbenchExtensionMetadata["navigationTrees"][number];

export interface RegisterWorkbenchExtensionNavigationItemsInput {
  createWhenExpression?: (when: NavigationItem["when"], item: NavigationItem) => string | undefined;
  metadata: Pick<WorkbenchExtensionMetadata, "navigationItems" | "navigationTrees">;
  workbench: WorkbenchModuleContext;
}

const toOwner = (ref: NavigationItem["owner"] | NavigationTree["owner"]): NavigationTreeOwner => ({
  kind: ref.kind,
  id: contributionRefId(ref),
  extensionId: ref.extensionId,
});

const isVisible = (
  workbench: WorkbenchModuleContext,
  item: NavigationItem,
  createWhenExpression: RegisterWorkbenchExtensionNavigationItemsInput["createWhenExpression"],
) => {
  const expression = createWhenExpression?.(item.when, item);
  if (!expression) return true;
  return workbench.context.matches(expression);
};

const toNode = (workbench: WorkbenchModuleContext, item: NavigationItem): TreeNode => ({
  id: item.id,
  label: text(item.label, item.id),
  icon: item.icon,
  canHide: true,
  canReorder: true,
  endContent:
    item.activityRefreshEvents !== undefined
      ? createElement(NavigationActivityDot, { workbench, itemId: item.id })
      : undefined,
  target: toWorkbenchNavigationTarget(item.action as ExtensionNavigationTarget, { extensionId: item.extensionId }),
});

const toSections = (
  workbench: WorkbenchModuleContext,
  items: NavigationItem[],
  nodes: Map<NavigationItem, TreeNode>,
  createWhenExpression: RegisterWorkbenchExtensionNavigationItemsInput["createWhenExpression"],
) => {
  const sections = new Map<string, TreeViewSection>();
  for (const item of items) {
    if (!isVisible(workbench, item, createWhenExpression)) continue;
    const label = item.group || undefined;
    const id = label ? `${item.extensionId}:${label}` : navigationSlotRootSectionId(item.slot as NavigationTreeSlot);
    const section = sections.get(id) ?? {
      id,
      label,
      collapsible: Boolean(label),
      canHide: true,
      canReorder: true,
      nodes: [],
    };
    section.nodes.push(nodes.get(item) ?? toNode(workbench, item));
    sections.set(id, section);
  }
  return [...sections.values()];
};

const groupItems = (items: NavigationItem[]) => {
  const groups = new Map<string, NavigationItem[]>();
  for (const item of items) {
    const owner = toOwner(item.owner);
    const key = `${item.extensionId}:${owner.kind}:${owner.id}:${item.slot}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
};

const defaultExpandedGroupIds = (items: NavigationItem[]) => [
  ...new Set(items.flatMap((item) => (item.group ? [`${item.extensionId}:${item.group}`] : []))),
];

const registerItems = (input: RegisterWorkbenchExtensionNavigationItemsInput) =>
  groupItems(input.metadata.navigationItems).map((items) => {
    const first = items[0]!;
    const resourceDependent = items.some((item) => item.when?.resourceType?.length || item.when?.metadata);
    // Every Sidenav read lists these rows again. The same row each time lets the tree skip rendering them.
    const nodes = new Map(items.map((item) => [item, toNode(input.workbench, item)]));
    return input.workbench.navigationTrees.registerContribution({
      id: `${first.extensionId}.navigation-items.${first.owner.kind}.${contributionRefId(first.owner)}.${first.slot}`,
      owner: toOwner(first.owner),
      sourceExtensionId: first.extensionId,
      declarationIndex: input.metadata.navigationItems.indexOf(first),
      slot: first.slot,
      defaultExpandedSectionIds: defaultExpandedGroupIds(items),
      ...(!resourceDependent ? { resolveResource: () => undefined } : {}),
      getSections: () => toSections(input.workbench, items, nodes, input.createWhenExpression),
      // Rows with a visibility condition appear and disappear as the workbench context changes.
      subscribeRefresh: items.some((item) => input.createWhenExpression?.(item.when, item))
        ? (listener) => {
            const visible = () =>
              items.map((item) => isVisible(input.workbench, item, input.createWhenExpression)).join();
            let current = visible();
            return {
              dispose: input.workbench.context.store.subscribe(() => {
                const next = visible();
                if (next === current) return;
                current = next;
                listener();
              }),
            };
          }
        : undefined,
      listActions: () =>
        items.map((item) => ({
          label: text(item.label, item.id),
          category: item.group || undefined,
          action: toWorkbenchNavigationTarget(item.action as ExtensionNavigationTarget, {
            extensionId: item.extensionId,
          }),
        })),
    });
  });

const registerTrees = (input: RegisterWorkbenchExtensionNavigationItemsInput) =>
  input.metadata.navigationTrees.map((tree, declarationIndex) => {
    const viewId = contributionRefId(tree.view);
    return input.workbench.navigationTrees.registerContribution({
      id: tree.id,
      idScope: tree.id,
      owner: toOwner(tree.owner),
      sourceExtensionId: tree.extensionId,
      declarationIndex: input.metadata.navigationItems.length + declarationIndex,
      slot: tree.slot as NavigationTreeSlot,
      viewId,
      ...(tree.resourceScope === "project" ? { resolveResource: () => undefined } : {}),
    });
  });

export const registerWorkbenchExtensionNavigationItems = (input: RegisterWorkbenchExtensionNavigationItemsInput) =>
  [...registerItems(input), ...registerTrees(input)] satisfies Disposable[];
