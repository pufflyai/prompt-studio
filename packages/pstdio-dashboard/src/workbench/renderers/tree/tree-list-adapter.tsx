import { Box } from "@chakra-ui/react";
import {
  resolveFileIconElement,
  Tooltip,
  type TreeListActionMenuItem,
  type TreeListNode,
  TreeRowTags,
  useFileIconThemePreference,
} from "@pstdio/ui";
import { DiffBubble } from "@pstdio/ui/diff";
import type { ReactNode } from "react";
import {
  type ResourceRef,
  resourceContextMenuPath,
  type TreeNode,
  type TreeViewSection,
  type WorkbenchCore,
} from "../../model";
import {
  getNavigationTreeNodeSource,
  getNavigationTreeSectionSource,
} from "../../model/registries/navigation/navigation-tree-node-source";
import { runUserAction } from "../../model/shared/run-user-action";
import { WorkbenchShortcutHint } from "../../shell/keybindings/shortcut-hint";
import { createWorkbenchResourceActions } from "../../shell/menus/resource-actions";
import { ActivityDot } from "../../shell/resource-changes/activity-dot";
import { resourceChangesFor } from "../../shell/resource-changes/change-store";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { createTreeActionItems, createTreeContextMenuItems, type TreeActionParamsRequest } from "./tree-actions";
import { createTreeCopyLinkAction } from "./tree-copy-link";
import { treeTabTarget } from "./tree-tab-drop";
import { TreeViewSkeleton } from "./tree-view-skeleton";

interface TreeNodeRenderContext {
  workbench: WorkbenchCore;
  resource?: ResourceRef;
  sectionSource?: { resource?: ResourceRef };
  isSidenav?: boolean;
  /** Row and section actions give way to keyboard hints while shortcut mode or its preview shows them. */
  shortcutHints?: boolean;
  onCommandError?: (error: unknown) => void;
  onRequestParams?: (request: TreeActionParamsRequest) => void;
}

export { resolveTreeListSelection } from "./tree-list-selection";

const findNode = (nodes: TreeNode[], nodeId: string, childrenByNodeId: Record<string, TreeNode[]>): TreeNode | null => {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const child = findNode([...(node.children ?? []), ...(childrenByNodeId[node.id] ?? [])], nodeId, childrenByNodeId);
    if (child) return child;
  }
  return null;
};
export const findNodeInSections = (
  sections: TreeViewSection[],
  nodeId: string,
  childrenByNodeId: Record<string, TreeNode[]>,
) => {
  for (const section of sections) {
    const node = findNode(section.nodes, nodeId, childrenByNodeId);
    if (node) return node;
  }
  return null;
};
const wrapTreeNodeIcon = (icon: ReactNode, iconTooltip: string | undefined) => {
  if (!iconTooltip) return icon;
  return (
    <Tooltip content={iconTooltip}>
      <Box as="span" display="inline-flex" alignItems="center" justifyContent="center">
        {icon}
      </Box>
    </Tooltip>
  );
};
const NativeTreeFileIcon = (props: { fileName: string }) => {
  const { activeFileIconTheme } = useFileIconThemePreference();
  return resolveFileIconElement(props.fileName, {
    theme: activeFileIconTheme,
  });
};
const resolveTreeNodeIcon = (node: TreeNode): ReactNode | undefined => {
  let icon: ReactNode | undefined;
  if (node.iconElement !== undefined) {
    icon = node.iconElement as ReactNode;
  } else if (node.fileName) {
    icon = <NativeTreeFileIcon fileName={node.fileName} />;
  } else if (node.resource?.icon || node.icon) {
    icon = (
      <WorkbenchIcon
        name={node.resource?.icon ?? node.icon}
        color={node.resource?.iconColor ?? node.iconColor}
        role={node.resource?.iconLabel ? "img" : undefined}
        aria-label={node.resource?.iconLabel}
        aria-hidden={node.resource?.iconLabel ? undefined : true}
      />
    );
  }
  return icon === undefined ? undefined : wrapTreeNodeIcon(icon, node.iconTooltip);
};
const resolveTreeNodeNavigationIntent = (node: TreeNode) => {
  if (node.target) return { id: "target", payload: node.target };
  if (node.resource) return { id: "resource", payload: node.resource };
  return undefined;
};
const resolveTreeNodeResource = (node: TreeNode): ResourceRef | undefined => {
  if (node.resource) return node.resource;
  return undefined;
};

const resolveTreeNodeEndContent = (node: TreeNode, resource: ResourceRef | undefined) => {
  if (node.endContent !== undefined) return node.endContent as ReactNode;
  if (node.badge || node.tags?.length) return <TreeRowTags tags={node.tags} badge={node.badge} />;
  const additions = resource?.metadata?.diffAdditions;
  const deletions = resource?.metadata?.diffDeletions;
  if (resource?.type !== "workspace" || typeof additions !== "number" || typeof deletions !== "number") {
    return undefined;
  }
  return <DiffBubble additions={additions} deletions={deletions} variant="ghost" size="small" />;
};
const toTreeListSectionEmptyNode = (section: TreeViewSection): TreeListNode | undefined => {
  if (!section.emptyState || section.nodes.length > 0) return undefined;
  return {
    id: `${section.id}:empty`,
    label: section.emptyState.title,
    description: section.emptyState.description,
    icon: section.emptyState.icon ? <WorkbenchIcon name={section.emptyState.icon} /> : undefined,
    disabled: true,
    rowVariant: "empty-state",
  };
};

const resolveSideTarget = (workbench: WorkbenchCore, target: TreeNode["target"]) => {
  if (!target) return;
  try {
    return treeTabTarget(workbench, target, "side");
  } catch {
    // A retained row can outlive its destination while an extension is being removed.
    return undefined;
  }
};

const toTreeListNode = (
  node: TreeNode,
  childrenByNodeId: Record<string, TreeNode[]>,
  context: TreeNodeRenderContext,
) => {
  const navigationIntent = resolveTreeNodeNavigationIntent(node);
  const resource = resolveTreeNodeResource(node);
  const owner = getNavigationTreeNodeSource(node);
  const commandContext = {
    resource: resource ?? (owner ? owner.resource : (context.resource ?? context.sectionSource?.resource)),
  };
  const customPath = node.contextMenuPath ?? node.menuPath;
  const resourcePath = resource ? resourceContextMenuPath(resource.type) : undefined;
  // Building a row menu resolves commands, context, and shortcuts. Large trees adapt every row but mount only
  // the visible ones, so the getters below build a menu when the rendered row first reads it. Copying the
  // node with a spread reads both getters immediately.
  let menuItems: TreeListActionMenuItem[] | undefined;
  let contextMenuItems: TreeListActionMenuItem[] | undefined;
  const matchingInlineAction = (commandId: string | undefined, label: string) =>
    commandId
      ? node.contextMenuActions?.find(
          (action) =>
            action.inlineInput &&
            action.label === label &&
            (action.inlineInput.commandId ?? action.commandId) === commandId,
        )
      : undefined;
  const resolveMenuItems = () => {
    if (menuItems) return menuItems;
    const copyLink = context.isSidenav && !node.disabled && createTreeCopyLinkAction(context.workbench, node.target);
    const sharedActions = resource
      ? createWorkbenchResourceActions(context.workbench, resource, {
          onRequestParams: (request, sourceCommandId) => {
            const inline = matchingInlineAction(sourceCommandId, request.request.label);
            context.onRequestParams?.(
              inline ? { ...request, inlineInput: inline.inlineInput, icon: inline.icon } : request,
            );
          },
          onCommandError: context.onCommandError,
        }).map((action) => ({
          id: action.key,
          label: action.label,
          commandId: action.commandId,
          icon: action.icon,
          group: action.group,
          disabled: action.isDisabled,
          endContent: action.endContent,
          separatorBefore: action.separatorBefore,
          runOnSelect: Boolean(action.onSelect),
          onAction: () => {
            action.onSelect?.();
            void action.onClick?.();
          },
        }))
      : [];
    const treeActions = createTreeContextMenuItems({
      actions: copyLink ? [...(node.contextMenuActions ?? []), copyLink] : node.contextMenuActions,
      menuPath: customPath?.join("/") !== resourcePath?.join("/") ? customPath : undefined,
      workbench: context.workbench,
      context: commandContext,
      onCommandError: context.onCommandError,
      onRequestParams: context.onRequestParams,
    });
    const replaced = new Set<TreeListActionMenuItem>();
    menuItems = sharedActions.map((shared) => {
      const inline = matchingInlineAction(shared.commandId, shared.label);
      const item = inline && treeActions.find((action) => action.id === inline.id);
      if (!item) return shared;
      replaced.add(item);
      return { ...shared, disabled: shared.disabled || item.disabled };
    });
    menuItems.push(...treeActions.filter((item) => !replaced.has(item)));
    return menuItems;
  };
  // Right-click also offers the row's inline actions, which the overflow menu leaves beside it, and
  // opening the row in Side when its target can open there, matching a drop on the Side tab strip.
  const resolveContextMenuItems = () => {
    if (contextMenuItems) return contextMenuItems;
    const items = resolveMenuItems();
    const inlineItems = createTreeContextMenuItems({
      actions: node.actions,
      workbench: context.workbench,
      context: commandContext,
      onCommandError: context.onCommandError,
      onRequestParams: context.onRequestParams,
    });
    const sideTarget = resolveSideTarget(context.workbench, node.target);
    const openInSide: TreeListActionMenuItem[] = sideTarget
      ? [
          {
            id: "tree-open-in-side",
            label: "Open in side panel",
            icon: <WorkbenchIcon name="PanelRight" />,
            separatorBefore: inlineItems.length + items.length > 0,
            onAction: () =>
              void runUserAction(context.workbench, "Open in side panel", () =>
                context.workbench.navigation.openTarget(sideTarget),
              ),
          },
        ]
      : [];
    // An inline action that the row's menu already offers under the same label appears once.
    const listed = new Set(items.map((item) => item.label));
    contextMenuItems = [...inlineItems.filter((item) => !listed.has(item.label)), ...items, ...openInSide];
    return contextMenuItems;
  };
  const treeNode: TreeListNode = {
    pagination: node.pagination,
    id: node.id,
    moveScope: node.moveScope,
    label: node.label,
    description: node.description,
    icon: resolveTreeNodeIcon(node),
    iconColor: node.resource?.iconColor ?? node.iconColor,
    tone: node.tone,
    tooltip: node.tooltip,
    disabled: node.disabled,
    rowVariant: node.rowVariant,
    inlineInput: node.inlineInput,
    showContextMenuTrigger: node.showContextMenuTrigger && !context.shortcutHints,
    canHide: node.canHide,
    canReorder: node.canReorder,
    canDrag: node.canDrag,
    canDrop: node.canDrop,
    hiddenByDefault: node.hiddenByDefault,
    actions: createTreeActionItems({
      actions: context.shortcutHints ? undefined : node.actions,
      workbench: context.workbench,
      context: commandContext,
      onCommandError: context.onCommandError,
      onRequestParams: context.onRequestParams,
    }),
    get endContent() {
      const original = resolveTreeNodeEndContent(node, resource);
      const existing =
        resource && resourceChangesFor(context.workbench)?.tracks(resource) ? (
          <>
            {original}
            <ActivityDot workbench={context.workbench} resource={resource} />
          </>
        ) : (
          original
        );
      const action =
        node.target ?? (node.commandId ? { kind: "command" as const, commandId: node.commandId } : undefined);
      return action ? (
        <WorkbenchShortcutHint workbench={context.workbench} action={action} modeOnly>
          {existing}
        </WorkbenchShortcutHint>
      ) : (
        existing
      );
    },
    get menuItems() {
      if (!node.menuPath) return undefined;
      const items = resolveMenuItems();
      return items.length > 0 ? items : undefined;
    },
    get contextMenuItems() {
      const items = resolveContextMenuItems();
      return items.length > 0 ? items : undefined;
    },
    ...(node.menuPlacement ? { menuPlacement: node.menuPlacement } : {}),
    isContainer: node.collapsible,
    collapsible: node.collapsible,
    isNavigable: Boolean(navigationIntent),
    navigationIntent,
    children: [...(node.children ?? []), ...(childrenByNodeId[node.id] ?? [])].map((child) =>
      toTreeListNode(child, childrenByNodeId, context),
    ),
  } as TreeListNode;
  return treeNode;
};
export const toTreeListSection = (
  section: TreeViewSection,
  childrenByNodeId: Record<string, TreeNode[]>,
  context: TreeNodeRenderContext,
) => {
  const sectionContext = {
    ...context,
    sectionSource: getNavigationTreeSectionSource(section),
    onRequestParams: (request: TreeActionParamsRequest) =>
      context.onRequestParams?.({ ...request, sectionId: section.id }),
  };
  const loading = section.loading && section.nodes.length === 0;
  const emptyNode = loading ? undefined : toTreeListSectionEmptyNode(section);
  return {
    id: section.id,
    // A known section whose entries are still loading keeps its place with skeleton rows.
    ...(loading ? { emptyState: <TreeViewSkeleton rows={3} label="Loading" /> } : {}),
    pagination: section.pagination,
    moveScope: section.moveScope,
    label: section.label,
    menuLabel: section.menuLabel,
    actions: createTreeActionItems({
      actions: context.shortcutHints ? undefined : section.actions,
      workbench: context.workbench,
      context: { resource: sectionContext.sectionSource ? sectionContext.sectionSource.resource : context.resource },
      onCommandError: context.onCommandError,
      onRequestParams: sectionContext.onRequestParams,
    }),
    contextMenuItems: createTreeContextMenuItems({
      actions: section.actions,
      workbench: context.workbench,
      context: { resource: sectionContext.sectionSource ? sectionContext.sectionSource.resource : context.resource },
      onCommandError: context.onCommandError,
      onRequestParams: sectionContext.onRequestParams,
    }),
    collapsible: section.collapsible,
    canHide: section.canHide,
    canReorder: section.canReorder,
    hiddenByDefault: section.hiddenByDefault,
    nodes: emptyNode
      ? [emptyNode]
      : section.nodes.map((node) => toTreeListNode(node, childrenByNodeId, sectionContext)),
  };
};
