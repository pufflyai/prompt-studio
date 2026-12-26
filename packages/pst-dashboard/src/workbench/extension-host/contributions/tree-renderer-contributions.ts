import type { CommandExecuteRequest } from "@pstdio/sdk/api";
import { commandRefId, isActionLayout } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import { workbenchText } from "@/workbench/model/shared/localization";
import type {
  Disposable,
  NavigationTarget,
  ResourceRef,
  TreeAction,
  TreeContext,
  TreeNode,
  TreeViewSection,
  WorkbenchModuleContext,
} from "../../model";
import { resourceReadIdentity } from "../../model/registries/resources/resource-read-identity";
import { rendererQueryKey } from "../../renderers/renderer-query-key";
import { shareEqualValue } from "../../renderers/share-equal-value";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";
import type { InternalWorkbenchExtensionMetadata as WorkbenchExtensionMetadata } from "../host/internal-workbench-extension-metadata";
import { localizeParamSchema } from "./param-schema-localization";
import { createQueryParams, executeCallback, executeTreeActionCommand } from "./tree-renderer-callbacks";
import type {
  ExtensionTreeAction,
  ExtensionTreeNode,
  ExtensionTreeRendererRecord,
  ExtensionTreeResource,
  ExtensionTreeSection,
  ExtensionTreeTarget,
  TargetCommandArgs,
} from "./tree-renderer-contribution-types";
import {
  type HostTreeDefaultNodesResolver,
  resolveHostTreeFooterNodes,
  resolveHostTreeHeaderNodes,
  treeViewsFor,
} from "./tree-renderer-host-defaults";
import { treePageLoader } from "./tree-renderer-pages";
import { extensionTreeStructure } from "./tree-renderer-structure";
import { viewComposition } from "./view-content";
export interface RegisterWorkbenchExtensionTreeRenderersInput {
  treeSources?: ReadonlyMap<string, (resource: ResourceRef | undefined, invalidate: () => void) => () => void>;
  executeCommand(commandId: string, body: CommandExecuteRequest, signal?: AbortSignal): Promise<unknown> | unknown;
  getHostTreeFooterNodes?: HostTreeDefaultNodesResolver;
  getHostTreeHeaderNodes?: HostTreeDefaultNodesResolver;
  publishesCommandRefreshEvents?: boolean;
  metadata: WorkbenchExtensionMetadata;
  projectId: string;
  /**
   * Host canonicalization for node resources. A host that gives extension
   * resources its own URIs (layout scopes, history, and hierarchy key on the
   * URI) must convert tree node resources the same way, or the same resource
   * gets a second identity when opened from a tree.
   */
  resolveNodeResource?: (resource: ExtensionTreeResource) => ResourceRef;
  /** Host presentation whose effects belong to the mounted row, including lazy and continuation rows. */
  renderNodeEndContent?: (resource: ResourceRef) => unknown;
  workbench: WorkbenchModuleContext;
}
const toActionParams = (params: unknown, fallback: Record<string, unknown> | undefined) => {
  if (params && typeof params === "object" && !Array.isArray(params)) return params as Record<string, unknown>;
  return fallback;
};
const toRecordParams = (params: object | undefined) =>
  params && !Array.isArray(params) ? (params as Record<string, unknown>) : undefined;
const maxReusedTreeNodes = 5000;
const createTreeMapper = (input: RegisterWorkbenchExtensionTreeRenderersInput, record: ExtensionTreeRendererRecord) => {
  // Node previews clone with object spreads; keep callback ownership on those clones.
  const originalNode = Symbol("extensionTreeNode");
  const getOriginalNode = (node: TreeNode) => (node as TreeNode & { [originalNode]?: ExtensionTreeNode })[originalNode];
  const runnerCommandId = `workbench.extensionTreeRenderer.${record.id}.command`;
  const resolveResource = (resource: ExtensionTreeResource): ResourceRef =>
    input.resolveNodeResource?.(resource) ?? resource;
  const mapEmptyState = (section: ExtensionTreeSection): TreeViewSection["emptyState"] => {
    if (!section.emptyState) return undefined;
    return {
      title: text(section.emptyState.title),
      description: text(section.emptyState.description),
      icon: section.emptyState.icon,
    };
  };
  const mapTarget = (
    target: ExtensionTreeTarget | undefined,
    node: ExtensionTreeNode | undefined,
    ctx: TreeContext,
  ): NavigationTarget | undefined => {
    if (!target) return undefined;
    const commandTargetOf = (
      commandTarget: Extract<
        ExtensionTreeTarget,
        {
          kind: "command";
        }
      >,
    ) => ({
      kind: "command" as const,
      commandId: runnerCommandId,
      args: {
        commandId: `${commandTarget.target.command.extensionId ?? record.extensionId}.command.${commandTarget.target.command.id}`,
        ...(node ? { nodeId: node.id } : {}),
        params: commandTarget.target.params,
        resource: node?.resource ?? ctx.resource,
        treeId: record.id,
      } satisfies TargetCommandArgs,
    });
    return toWorkbenchNavigationTarget(target, {
      commandTargetOf,
      extensionId: record.extensionId,
      projectId: input.projectId,
    });
  };
  const mapAction = (
    action: ExtensionTreeAction,
    node: ExtensionTreeNode | undefined,
    ctx: TreeContext,
  ): TreeAction => {
    const commandId = action.command
      ? commandRefId({ ...action.command, extensionId: action.command.extensionId ?? record.extensionId })
      : undefined;
    const command = input.metadata.commands.find((entry) => entry.id === commandId);
    return {
      id: action.id,
      ...(isActionLayout(action.actionLayout) && { actionLayout: action.actionLayout }),
      resourceMutation: command?.resourceMutation,
      copyResultToClipboard: command?.copyResultToClipboard,
      label: text(action.label),
      icon: action.icon,
      args: toRecordParams(action.params),
      params: localizeParamSchema(action.input, text, record.extensionId, command?.confirmation?.confirmedParam),
      submitLabel: action.submitLabel,
      copyText: action.copyText,
      inlineInput: action.inputPresentation ? { ...action.inputPresentation, nodeId: node?.id, commandId } : undefined,
      when: action.when,
      disabled: action.disabled,
      run: commandId
        ? async (params, execution) => {
            const resource = node?.resource ?? (execution === undefined ? ctx.resource : execution.resource);
            const actionParams = toActionParams(params, toRecordParams(action.params));
            if (action.command?.extensionId === "pstdio") {
              await input.workbench.commands.executeCommand(commandId, actionParams, {
                ...execution,
                resource,
              });
              return;
            }
            const { refreshedByEvent } = await executeTreeActionCommand(
              input,
              record,
              commandId,
              actionParams,
              resource,
              execution?.onAdmitted,
            );
            // The command event already invalidates the owning view when the host forwards it.
            if (!refreshedByEvent) ctx.refresh();
          }
        : undefined,
    };
  };
  // Each load maps fresh extension data, with new action functions. A node whose data equals its previous
  // load keeps its previous mapping, so the tree shares it and does not render that row again. Mapped actions
  // and continuation reads use their captured query scope, so scope changes start over.
  // The map holds one entry per node id.
  let previousMappings = {
    scope: "",
    nodes: new Map<string, { node: ExtensionTreeNode; mapped: TreeNode }>(),
  };
  const mapNode = (node: ExtensionTreeNode, ctx: TreeContext): TreeNode => {
    const scope = JSON.stringify([ctx.resource, ctx.filter, ctx.pageParams, ctx.viewId, ctx.state]);
    if (scope !== previousMappings.scope || previousMappings.nodes.size > maxReusedTreeNodes) {
      previousMappings = { scope, nodes: new Map() };
    }
    const previous = previousMappings.nodes.get(node.id);
    if (previous && shareEqualValue(previous.node, node) === previous.node) return previous.mapped;
    const resource = node.resource ? resolveResource(node.resource) : undefined;
    const mapped: TreeNode = {
      id: node.id,
      selected: node.selected,
      label: text(node.label),
      icon: node.icon,
      iconColor: node.iconColor,
      tone: node.tone,
      fileName: node.fileName,
      showContextMenuTrigger: node.showContextMenuTrigger,
      badge: node.badge,
      tags: node.tags,
      iconTooltip: node.iconTooltip,
      tooltip: node.tooltip,
      resource,
      endContent: resource && !node.badge ? input.renderNodeEndContent?.(resource) : undefined,
      target: mapTarget(node.target, node, ctx),
      rowVariant: node.rowVariant,
      actions: node.actions?.map((action) => mapAction(action, node, ctx)),
      contextMenuActions: node.contextMenuActions?.map((action) => mapAction(action, node, ctx)),
      collapsible: node.collapsible,
      disabled: node.disabled,
      children: node.children?.map((child) => mapNode(child, ctx)),
      nextPage: treePageLoader(input, record, ctx, { kind: "node", node }, mapNode, node.nextCursor),
      description: node.description,
      contextValue: node.contextValue,
      hiddenByDefault: node.hiddenByDefault,
      canHide: node.canHide,
      canDrag: node.canDrag,
      canDrop: node.canDrop,
      // Owner-managed drops can have a meaningful order even when navigation customization is locked.
      reorderPreview: typeof node.metadata?.reorderPreview === "boolean" ? node.metadata.reorderPreview : undefined,
      canReorder: node.canReorder,
    };
    Object.assign(mapped, { [originalNode]: node });
    previousMappings.nodes.set(node.id, { node, mapped });
    return mapped;
  };
  const mapSections = (sections: ExtensionTreeSection[], ctx: TreeContext): TreeViewSection[] =>
    sections.map((section) => ({
      id: section.id,
      label: text(section.label),
      actions: section.actions?.map((action) => mapAction(action, undefined, ctx)),
      collapsible: section.collapsible,
      defaultExpanded: section.defaultExpanded,
      groupsAsSections: section.groupsAsSections,
      emptyState: mapEmptyState(section),
      nodes: section.nodes.map((node) => mapNode(node, ctx)),
      nextPage: treePageLoader(input, record, ctx, { kind: "section", id: section.id }, mapNode, section.nextCursor),
      hiddenByDefault: section.hiddenByDefault,
      canHide: section.canHide,
    }));
  const mapNodes = (nodes: ExtensionTreeNode[], ctx: TreeContext): TreeNode[] =>
    nodes.map((node) => mapNode(node, ctx));
  return { mapNodes, mapSections, getOriginalNode, runnerCommandId };
};
const isTreeSectionArray = (value: unknown): value is ExtensionTreeSection[] =>
  Array.isArray(value) && value.every((section) => section && typeof section === "object" && "nodes" in section);
const isTreeNodeArray = (value: unknown): value is ExtensionTreeNode[] =>
  Array.isArray(value) && value.every((node) => node && typeof node === "object" && "id" in node);
const hostNodeSection = (id: string, nodes: TreeNode[]): TreeViewSection[] =>
  nodes.length > 0 ? [{ id, nodes, canReorder: false }] : [];
const registerTree = (input: RegisterWorkbenchExtensionTreeRenderersInput, record: ExtensionTreeRendererRecord) => {
  const mapper = createTreeMapper(input, record);
  const subscribe = input.treeSources?.get(record.id);
  const treeViews = treeViewsFor(input.metadata, record);
  const commandDisposable = input.workbench.commands.registerCommand(
    { id: mapper.runnerCommandId, label: `${text(record.title, record.id)} tree command` },
    {
      execute: async (rawArgs) => {
        const args = rawArgs as TargetCommandArgs;
        const { value } = await executeTreeActionCommand(input, record, args.commandId, args.params, args.resource);
        for (const view of input.workbench.views.listViews()) {
          if (view.body.kind === "file") input.workbench.views.refreshView(view.id);
        }
        return value;
      },
    },
  );
  const treeDisposable = input.workbench.views.registerView({
    id: record.id,
    ...viewComposition(record),
    header: record.headerViewId ? { viewId: record.headerViewId } : undefined,
    title: text(record.title, record.id),
    icon: record.icon,
    body: {
      kind: "tree",
      queryEvents: record.refreshEventIds,
      queryScope: { projectId: input.projectId, extensionId: record.extensionId },
      // Bound selection and authority affect reads; resolved display labels do not.
      getReadKey: (ctx) => rendererQueryKey([resourceReadIdentity(ctx.resource), ctx.pageParams]),
      subscribe: subscribe ? (ctx, invalidate) => subscribe(ctx.resource, invalidate) : undefined,
      getStructure: record.structure ? (ctx) => extensionTreeStructure(record, ctx.resource) : undefined,
      searchable: record.searchable,
      searchPlaceholder: text(record.searchPlaceholder, workbenchText("searchFiles")),
      defaultExpandedNodeIds: record.defaultExpandedNodeIds,
      defaultExpandedSectionIds: record.defaultExpandedSectionIds,
      getHeader: async (ctx) => {
        const hostHeader = await resolveHostTreeHeaderNodes({
          ctx,
          getHostTreeHeaderNodes: input.getHostTreeHeaderNodes,
          record,
          treeViews,
        });
        if (!record.headerHandlerId) return hostNodeSection(`${record.id}:host-header`, hostHeader);
        const result = await executeCallback(
          input,
          record,
          record.headerHandlerId,
          createQueryParams(input, record, ctx),
          ctx.signal,
        );
        const extensionHeader = isTreeSectionArray(result) ? mapper.mapSections(result, ctx) : [];
        return [...hostNodeSection(`${record.id}:host-header`, hostHeader), ...extensionHeader];
      },
      getBody: async (ctx) => {
        const result = await executeCallback(
          input,
          record,
          record.bodyHandlerId,
          createQueryParams(input, record, ctx),
          ctx.signal,
        );
        if (!isTreeSectionArray(result)) return [];
        return mapper.mapSections(result, ctx);
      },
      getFooter: async (ctx) => {
        const hostFooter = await resolveHostTreeFooterNodes({
          ctx,
          getHostTreeFooterNodes: input.getHostTreeFooterNodes,
          record,
          treeViews,
        });
        if (!record.footerHandlerId) return hostNodeSection(`${record.id}:host-footer`, hostFooter);
        const result = await executeCallback(
          input,
          record,
          record.footerHandlerId,
          createQueryParams(input, record, ctx),
          ctx.signal,
        );
        const extensionFooter = isTreeSectionArray(result) ? mapper.mapSections(result, ctx) : [];
        return [...extensionFooter, ...hostNodeSection(`${record.id}:host-footer`, hostFooter)];
      },
      moveNode: record.moveHandlerId
        ? async (source, target, ctx) => {
            const originalSource = mapper.getOriginalNode(source);
            const originalTarget = target ? mapper.getOriginalNode(target) : undefined;
            if (!originalSource?.canDrag || (target && !originalTarget?.canDrop)) return;
            await executeCallback(input, record, record.moveHandlerId!, {
              ...createQueryParams(input, record, ctx),
              source: originalSource,
              target: originalTarget,
              position: ctx.position ?? "inside",
            });
            ctx.refresh();
          }
        : undefined,
      getChildren: async (node, ctx) => {
        if (!record.childrenHandlerId) return node.children ?? [];
        const originalNode = mapper.getOriginalNode(node);
        if (!originalNode) return node.children ?? [];
        const result = await executeCallback(
          input,
          record,
          record.childrenHandlerId,
          createQueryParams(input, record, ctx, originalNode),
          ctx.signal,
        );
        return isTreeNodeArray(result) ? mapper.mapNodes(result, ctx) : [];
      },
    },
  });
  return {
    dispose() {
      treeDisposable.dispose();
      commandDisposable.dispose();
    },
  };
};
export const registerWorkbenchExtensionTreeRenderers = (input: RegisterWorkbenchExtensionTreeRenderersInput) => {
  const disposables: Disposable[] = [];
  for (const record of input.metadata.treeRenderers ?? []) {
    disposables.push(registerTree(input, record));
  }
  return {
    dispose() {
      for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
    },
  };
};
