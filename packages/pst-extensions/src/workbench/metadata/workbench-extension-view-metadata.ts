import type { WorkbenchExtensionMetadata, WorkbenchExtensionViewBody } from "@pstdio/sdk/api";
import type { CommandRef, PackageAssetDescriptor, ViewBody, WebviewContribution } from "@pstdio/sdk/extensions";
import { normalizeKanbanViewDefaults, normalizeResourceListViewDefaults } from "pst-api-contracts";
import type { ExtensionRuntime } from "../../types/runtime";
import {
  commandRef,
  normalizedRef,
  normalizeTarget,
  refreshEventIds,
} from "./workbench-extension-metadata-normalizers";

type WorkbenchExtensionWebview = Extract<WorkbenchExtensionViewBody, { kind: "webview" }>["webview"];

export interface ResolveWorkbenchExtensionWebviewInput {
  extensionId: string;
  extensionName: string;
  id: string;
  sourcePath: string;
  webview: WebviewContribution & { entry: PackageAssetDescriptor };
}

export type ResolveWorkbenchExtensionWebview = (
  input: ResolveWorkbenchExtensionWebviewInput,
) => WorkbenchExtensionWebview | null | undefined;

interface ViewMetadataInput {
  resolveWebview?: ResolveWorkbenchExtensionWebview;
}

const resolveWebview = (input: ViewMetadataInput, view: ExtensionRuntime["views"][number]) => {
  const body = view.contribution.body;
  if (body.kind !== "webview" || !input.resolveWebview) return null;
  return (
    input.resolveWebview({
      extensionId: view.extensionId,
      extensionName: view.name,
      id: view.id,
      sourcePath: view.sourcePath,
      webview: body,
    }) ?? null
  );
};

const commandActions = <T extends { command: CommandRef }>(actions: readonly T[] | undefined, extensionId: string) =>
  actions?.map((action) => ({ ...action, command: commandRef(action.command, extensionId) }));

const workbenchQueryMode = (mode: "paged" | "static" | undefined) => (mode === "paged" ? mode : undefined);

const toNativeViewBody = (
  view: ExtensionRuntime["views"][number],
): Exclude<WorkbenchExtensionViewBody, { kind: "webview" | "tabs" }> => {
  const body = view.contribution.body as Exclude<ViewBody, { kind: "webview" | "tabs" }>;
  const handlers = body as typeof body & Record<string, unknown>;
  if (body.kind === "actionBar") {
    return {
      kind: "actionBar",
      orientation: body.orientation,
      queryHandlerId: String(handlers.queryHandlerId),
      refreshEventIds: refreshEventIds(body.refreshEvents, view.extensionId),
    };
  }
  const resourceKind = normalizedResourceKind(body, view.extensionId);
  if (body.kind === "terminal") {
    return {
      kind: "terminal",
      ...(resourceKind ? { resourceKind: resourceKind.id } : {}),
      sessionHandlerId: String(handlers.sessionHandlerId),
    };
  }
  const common = {
    ...(resourceKind ? { resourceKind: resourceKind.id } : {}),
    refreshEventIds: refreshEventIds(body.refreshEvents, view.extensionId),
    emptyTitle: body.emptyTitle,
    emptyDescription: body.emptyDescription,
  };
  if (body.kind === "chat") {
    return {
      kind: "chat",
      ...common,
      draftKey: body.draftKey,
      browserDraft: body.browserDraft ? {} : undefined,
      initial: body.initial,
      queryHandlerId: String(handlers.queryHandlerId),
      actionHandlerId: String(handlers.actionHandlerId),
      loadDraftHandlerId: handlers.loadDraftHandlerId as string | undefined,
      saveDraftHandlerId: handlers.saveDraftHandlerId as string | undefined,
      resolveLinkHandlerId: handlers.resolveLinkHandlerId as string | undefined,
      resolveImageHandlerId: handlers.resolveImageHandlerId as string | undefined,
      stream: body.stream ? commandRef(body.stream, view.extensionId) : undefined,
    };
  }
  if (body.kind === "tree") {
    return {
      kind: "tree",
      ...common,
      structure: body.structure,
      searchable: body.searchable,
      searchPlaceholder: body.searchPlaceholder,
      headerHandlerId: handlers.headerHandlerId as string | undefined,
      bodyHandlerId: String(handlers.bodyHandlerId),
      childrenHandlerId: handlers.childrenHandlerId as string | undefined,
      pageHandlerId: handlers.pageHandlerId as string | undefined,
      moveHandlerId: handlers.moveHandlerId as string | undefined,
      footerHandlerId: handlers.footerHandlerId as string | undefined,
      defaultExpandedSectionIds: body.defaultExpandedSectionIds,
      defaultExpandedNodeIds: body.defaultExpandedNodeIds,
    };
  }
  if (body.kind === "file") {
    return {
      kind: "file",
      ...common,
      saveMode: body.saveMode,
      document: body.document,
      loadHandlerId: String(handlers.loadHandlerId),
      saveHandlerId: handlers.saveHandlerId as string | undefined,
    };
  }
  if (body.kind === "controls") {
    return {
      kind: "controls",
      toolbarActions: commandActions(body.toolbarActions, view.extensionId)?.map((action) => ({
        ...action,
        params: action.params ? { ...action.params } : undefined,
      })),
      ...common,
      queryHandlerId: String(handlers.queryHandlerId),
      valueChangeHandlerId: handlers.valueChangeHandlerId as string | undefined,
      applyHandlerId: handlers.applyHandlerId as string | undefined,
      resetHandlerId: handlers.resetHandlerId as string | undefined,
      defaultValues: body.defaultValues,
      density: body.density,
    };
  }
  if (body.kind === "dataTable") {
    return {
      kind: "dataTable",
      queryMode: workbenchQueryMode(body.queryMode),
      ...common,
      columns: body.columns,
      queryHandlerId: String(handlers.queryHandlerId),
      selectionMode: body.selectionMode,
      selectionActions: commandActions(body.selectionActions, view.extensionId),
      rowActions: commandActions(body.rowActions, view.extensionId),
      toolbarActions: commandActions(body.toolbarActions, view.extensionId)?.map((action) => ({
        ...action,
        params: action.params ? { ...action.params } : undefined,
      })),
      rowActivationHandlerId: handlers.rowActivationHandlerId as string | undefined,
      initialPageSize: body.initialPageSize,
      pageSizeOptions: body.pageSizeOptions,
      defaultSettings: body.defaultSettings,
      defaultFilter: body.defaultFilter,
      defaultSorts: body.defaultSorts,
      defaultViews: body.defaultViews,
      defaultActiveViewId: body.defaultActiveViewId,
    };
  }
  return {
    kind: body.kind,
    queryMode: workbenchQueryMode(body.queryMode),
    initialPageSize: body.initialPageSize,
    ...common,
    attributes: body.attributes?.map((attribute) => ({
      ...attribute,
      type:
        attribute.type.kind === "enum" || attribute.type.kind === "enum-multi"
          ? {
              ...attribute.type,
              options: attribute.type.options.map((option) => ({
                ...option,
                noteAction: option.noteAction ? normalizeTarget(option.noteAction, view.extensionId) : undefined,
                contextMenuActions: option.contextMenuActions?.map((item) => ({
                  ...item,
                  action: normalizeTarget(item.action, view.extensionId),
                })),
              })),
            }
          : attribute.type,
    })),
    queryHandlerId: String(handlers.queryHandlerId),
    attributeChangeHandlerId: handlers.attributeChangeHandlerId as string | undefined,
    moveHandlerId: handlers.moveHandlerId as string | undefined,
    supportsFieldsOnly: body.supportsFieldsOnly,
    schemaRefreshEventIds:
      body.schemaRefreshEvents === undefined
        ? undefined
        : (refreshEventIds(body.schemaRefreshEvents, view.extensionId) ?? []),
    columnActionHandlerId: handlers.columnActionHandlerId as string | undefined,
    rowActivationHandlerId: handlers.rowActivationHandlerId as string | undefined,
    createRow: body.createRow
      ? {
          ...body.createRow,
          command: commandRef(body.createRow.command, view.extensionId),
          attachments: body.createRow.attachments
            ? {
                ...body.createRow.attachments,
                command: commandRef(body.createRow.attachments.command, view.extensionId),
              }
            : undefined,
        }
      : undefined,
    rowActions: commandActions(body.rowActions, view.extensionId),
    toolbarActions: commandActions(body.toolbarActions, view.extensionId)?.map((action) => ({
      ...action,
      params: action.params ? { ...action.params } : undefined,
    })),
    ...(body.kind === "resourceList" ? normalizeResourceListViewDefaults(body) : normalizeKanbanViewDefaults(body)),
    defaultActiveViewId: body.defaultActiveViewId,
    hideToolbar: body.hideToolbar,
  };
};

const toViewBody = (view: ExtensionRuntime["views"][number]) => {
  const { body } = view.contribution;
  if (body.kind !== "tabs") return toNativeViewBody(view);
  return {
    kind: "tabs" as const,
    default: body.default,
    tabs: body.tabs.map((tab) => ({ ...tab, view: normalizedRef(tab.view, view.extensionId) })),
  };
};

export const toViewRecord = (
  input: ViewMetadataInput,
  view: ExtensionRuntime["views"][number],
): WorkbenchExtensionMetadata["views"][number] | null => {
  const webview = resolveWebview(input, view);
  if (view.contribution.body.kind === "webview" && !webview) return null;
  return {
    id: view.id,
    localId: view.localId,
    extensionId: view.extensionId,
    title: view.contribution.title,
    icon: view.contribution.icon,
    header: view.contribution.header
      ? { view: normalizedRef(view.contribution.header.view, view.extensionId) }
      : undefined,
    ...(view.live && {
      live: {
        queryHandlerId: view.live.queryHandlerId,
        refreshEventIds: refreshEventIds(view.live.refreshEvents, view.extensionId),
      },
    }),
    ...(view.contribution.content && { content: view.contribution.content }),
    ...(view.contribution.presentation && { presentation: view.contribution.presentation }),
    body: webview ? { kind: "webview", webview } : toViewBody(view),
  };
};

const normalizedResourceKind = (
  body: Exclude<ViewBody, { kind: "webview" | "actionBar" | "tabs" }>,
  extensionId: string,
) => (body.resourceKind ? normalizedRef(body.resourceKind, extensionId) : undefined);
