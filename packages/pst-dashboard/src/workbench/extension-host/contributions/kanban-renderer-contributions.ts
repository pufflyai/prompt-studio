import {
  isNavigationTarget,
  type KanbanRendererBoardColumnConfig as WireBoardColumnConfig,
} from "@pstdio/sdk/extensions";
import { renderBadgeListDisplay } from "@pstdio/ui/kanban-contributions";
import { kanbanBuiltInViews, type WorkbenchExtensionKanbanRendererRecord } from "pst-api-contracts";
import { text } from "pst-extensions/workbench";
import { createElement } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { Disposable, ResourceRef } from "../../model";
import type { KanbanRendererPlacementBinding } from "../../model/registries/renderers/kanban-renderer-registry";
import { acceptRendererPage } from "../../model/registries/renderers/renderer-page";
import { runUserAction } from "../../model/shared/run-user-action";
import { WorkbenchIcon } from "../../public/react";
import type { ReactAttributeDescriptor as AttributeDescriptor } from "../../renderers/kanban/kanban-presentation";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";
import type { CreateOperationFeedback } from "../host/workbench-create-operation";
import type {
  ExecuteWorkbenchExtensionCommandInput,
  WorkbenchExtensionCommandContext,
} from "../host/workbench-extension-command";
import { collectionBadgeTarget } from "./collection-badge-navigation";
import { createCollectionViewsProvider } from "./collection-views-provider";
import type { WorkbenchExtensionKanbanRendererAdapter } from "./kanban-renderer-adapter";
import { toWorkbenchBoardColumnConfig } from "./kanban-renderer-board-config";
import {
  createMutableAttributeSource,
  defaultResolveRowActionResource,
  defaultResolveRowResource,
  executeKanbanRendererCommand,
  type KanbanRendererRow,
  type Localizer,
  registerRowActionCommands,
  runDefaultRowAction,
  toCreateFields,
} from "./kanban-renderer-contribution-helpers";
import { toCreateRowHandler } from "./kanban-renderer-creation";
import { createBoardLane } from "./kanban-renderer-lane";
import { createKanbanRendererQuery } from "./kanban-renderer-query";
import { createKanbanQueryPresentation } from "./kanban-renderer-query-result";
import { viewComposition } from "./view-content";
import { mapViewToolbarActions } from "./view-toolbar-actions";

type ColumnConfigRecord = Record<string, WireBoardColumnConfig>;

const createRowActionIcon = (icon: string | undefined) =>
  icon ? createElement(WorkbenchIcon, { name: icon, size: 16 }) : undefined;

const toCreateRowConfig = (record: WorkbenchExtensionKanbanRendererRecord, localize: Localizer) => {
  if (!record.createRow) return undefined;
  return {
    title: localize(record.createRow.title, "Create row"),
    presentation: record.createRow.presentation,
    submitLabel: localize(record.createRow.submitLabel, "Create"),
    fields: toCreateFields(record, localize),
    labels: {
      cancel: localize(record.createRow.labels?.cancel, workbenchText("cancel")),
      properties: localize(record.createRow.labels?.properties, "Properties"),
      submitError: localize(record.createRow.labels?.submitError, workbenchText("createResourceFailed")),
      removeFile: localize(record.createRow.labels?.removeFile, workbenchText("removeFile")),
      submitWithoutOpening: localize(undefined, "Create without opening"),
    },
  };
};

const toRowClick = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  adapter: WorkbenchExtensionKanbanRendererAdapter,
  resolveRowResource: (
    record: WorkbenchExtensionKanbanRendererRecord,
    row: KanbanRendererRow,
  ) => ResourceRef | undefined,
  toActivatedRow: (row: KanbanRendererRow) => KanbanRendererRow,
) => {
  if (record.rowActivationHandlerId) {
    return async (
      row: KanbanRendererRow,
      invocation?: Pick<ExecuteWorkbenchExtensionCommandInput, "signal" | "isViewerCurrent">,
    ) => {
      const resource = resolveRowResource(record, row);
      await executeKanbanRendererCommand(
        context,
        record,
        record.rowActivationHandlerId!,
        { row: toActivatedRow(row) },
        resource,
        invocation,
      );
    };
  }
  if (!adapter.onRowClick) return undefined;
  return (row: KanbanRendererRow) => adapter.onRowClick?.({ record, row, resource: resolveRowResource(record, row) });
};

const toRowContextMenuActions = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  adapter: WorkbenchExtensionKanbanRendererAdapter,
  localize: Localizer,
  resolveRowActionResource: (
    record: WorkbenchExtensionKanbanRendererRecord,
    row: KanbanRendererRow,
  ) => ResourceRef | undefined,
) => {
  const actions = record.rowActions;
  if (!actions?.length) return undefined;
  return (row: KanbanRendererRow) =>
    actions.map((action) => {
      const resource = resolveRowActionResource(record, row);
      const runDefault = () => runDefaultRowAction(context, record, action, row, resource, localize);
      return {
        key: action.id,
        label: localize(action.label, action.id),
        commandId: action.commandId,
        icon: createRowActionIcon(action.icon),
        onClick: () =>
          adapter.executeRowAction
            ? adapter.executeRowAction({ record, action, row, resource, runDefault })
            : runDefault(),
      };
    });
};

export const registerWorkbenchExtensionKanbanRenderers = (
  context: WorkbenchExtensionCommandContext,
  records: readonly WorkbenchExtensionKanbanRendererRecord[],
  adapter: WorkbenchExtensionKanbanRendererAdapter = {},
) => {
  const disposables: Disposable[] = [];
  const localize: Localizer =
    adapter.resolveLabel ?? ((value, fallback) => text(value as Parameters<typeof text>[0], fallback));
  const decorate = (record: WorkbenchExtensionKanbanRendererRecord, attribute: AttributeDescriptor) => {
    const withBuiltInDisplay =
      attribute.display?.kind === "badge-list"
        ? {
            ...attribute,
            render: (value: unknown, row: KanbanRendererRow) =>
              renderBadgeListDisplay(attribute, value, row, undefined, (id) => {
                if (attribute.display?.kind !== "badge-list") return;
                const target = collectionBadgeTarget(
                  row,
                  attribute.display.itemsAttributeId,
                  id,
                  record.extensionId,
                  context.projectId,
                );
                return target
                  ? () => {
                      void context.workbench.navigation.openTarget(target);
                    }
                  : undefined;
              }),
          }
        : attribute;
    return adapter.decorateAttribute?.(record, withBuiltInDisplay) ?? withBuiltInDisplay;
  };
  const resolveRowResource = adapter.resolveRowResource ?? defaultResolveRowResource;
  const resolveRowActionResource = adapter.resolveRowActionResource ?? defaultResolveRowActionResource;
  const afterMutation = adapter.onAfterMutation ?? (() => {});

  const runMutation = (
    record: WorkbenchExtensionKanbanRendererRecord,
    commandId: string,
    params: Record<string, unknown>,
    resource?: ResourceRef,
    feedback?: CreateOperationFeedback,
  ) =>
    executeKanbanRendererCommand(context, record, commandId, params, resource, { createFeedback: feedback }).then(
      (result) => {
        afterMutation(record);
        return result;
      },
    );

  for (const record of records) {
    const reportUnknownDisplay = (attributeId: string, kind: string) =>
      context.workbench.notifications.show({
        id: `workbench.extension.${record.extensionId}.kanban.${record.id}.display.${attributeId}`,
        level: "error",
        title: workbenchText("extensionDisplayUnavailable"),
        message: `Attribute "${attributeId}" in renderer "${record.id}" uses unknown display kind "${kind}".`,
      });
    // Each placement reads and writes its own resource and keeps its own query metadata.
    const createBody = (resource?: ResourceRef) => {
      const attributes = createMutableAttributeSource(
        record,
        record.attributes,
        localize,
        decorate,
        reportUnknownDisplay,
        (target) => {
          const mapped = toWorkbenchNavigationTarget(target, {
            extensionId: record.extensionId,
            projectId: context.projectId,
          });
          void runUserAction(context.workbench, workbenchText("openGroupAction"), () =>
            context.workbench.navigation.openTarget(mapped, { projectId: context.projectId }),
          );
        },
      );
      let wireAttributes = record.attributes;
      let columnConfigs: ColumnConfigRecord | undefined;
      const query = createKanbanRendererQuery({
        context,
        record,
        resource,
        rowResource: (row) => resolveRowResource(record, row),
        onMetadata: (value) => {
          wireAttributes = value.attributes ?? wireAttributes;
          attributes.set(wireAttributes);
          columnConfigs = value.boardColumnConfigs;
        },
      });
      const presentation = createKanbanQueryPresentation(attributes, localize);
      const readResult = async (state: import("../../model").KanbanRendererQueryState, signal: AbortSignal) => {
        const { metadata, ...result } = await query.read(state, signal);
        return { ...result, ...(metadata ? presentation(metadata) : {}) };
      };
      const mutate = (
        target: WorkbenchExtensionKanbanRendererRecord,
        commandId: string,
        params: Record<string, unknown>,
        feedback?: CreateOperationFeedback,
      ) => runMutation(target, commandId, params, resource, feedback);
      const onRowActivate = toRowClick(context, record, adapter, resolveRowResource, query.original);
      return {
        lane: createBoardLane(context, record, resource),
        attributes: attributes.source,
        getBoardColumnConfig: (groupKey: string) => toWorkbenchBoardColumnConfig(columnConfigs?.[groupKey], localize),
        onRowActivate,
        executeQuery: async (state: import("../../model").KanbanRendererQueryState, signal: AbortSignal) =>
          (await query.read(state, signal)).rows,
        executeQueryResult: readResult,
        executePage:
          record.queryMode === "paged"
            ? async (
                state: import("../../model").KanbanRendererQueryState & {
                  page: import("@pstdio/sdk/extensions").CollectionPageRequest;
                },
                signal: AbortSignal,
              ) => {
                const result = await readResult(state, signal);
                return { ...result, ...acceptRendererPage(result, state.page) };
              }
            : undefined,
        onAttributeChange: record.attributeChangeHandlerId
          ? (rowId: string, attributeId: string, value: unknown) =>
              mutate(record, record.attributeChangeHandlerId!, { rowId, attributeId, value }).then(() => undefined)
          : undefined,
        onMove: record.moveHandlerId
          ? (move: import("@pstdio/sdk/extensions").KanbanRendererMove) =>
              mutate(record, record.moveHandlerId!, { ...move }).then(() => undefined)
          : undefined,
        onCreateRow: toCreateRowHandler(record, adapter, mutate, async (row, invocation) => {
          const target = row.target;
          if (
            isNavigationTarget(target) &&
            target.kind === "page" &&
            target.resource?.id === row.id &&
            (!target.resource.projectId || target.resource.projectId === context.projectId)
          ) {
            await runUserAction(context.workbench, workbenchText("openCommandResult"), () =>
              context.workbench.navigation.openTarget(
                toWorkbenchNavigationTarget(target, {
                  extensionId: record.extensionId,
                  projectId: context.projectId,
                }),
                { projectId: context.projectId, isViewerCurrent: invocation.isViewerCurrent },
              ),
            );
            return true;
          }
          if (!record.rowActivationHandlerId || !onRowActivate) return false;
          await runUserAction(context.workbench, workbenchText("openCommandResult"), () =>
            onRowActivate(row, invocation),
          );
          return true;
        }),
        onColumnAction: record.columnActionHandlerId
          ? async (columnId: string, actionId: string) => {
              await mutate(record, record.columnActionHandlerId!, { columnId, actionId });
            }
          : undefined,
      };
    };
    const body = createBody();
    const builtIns = kanbanBuiltInViews(record);

    disposables.push(...registerRowActionCommands(context, record, localize));
    disposables.push(
      context.workbench.views.registerView({
        id: record.id,
        ...viewComposition(record),
        header: record.headerViewId ? { viewId: record.headerViewId } : undefined,
        title: localize(record.title, record.id),
        icon: record.icon,
        body: {
          kind: record.kind === "resourceList" ? "resourceList" : "kanban",
          queryEvents: record.refreshEventIds,
          queryScope: { projectId: context.projectId, extensionId: record.extensionId },
          resourceKind: record.resourceKind,
          toolbarActions: mapViewToolbarActions(record),
          initialPageSize: record.initialPageSize,
          listRowActions: () =>
            (record.rowActions ?? []).map((action) => ({
              commandId: action.commandId,
              label: localize(action.label, action.id),
            })),
          storageScope: context.projectId,
          defaultSettings: builtIns.settings,
          defaultFilter: record.defaultFilter,
          defaultSorts: record.defaultSorts,
          viewsProvider: createCollectionViewsProvider(context, record, adapter),
          defaultViews: builtIns.views.map((view) => ({ ...view, title: localize(view.title, view.id) })),
          defaultActiveViewId: record.defaultActiveViewId,
          emptyTitle: localize(record.emptyTitle, ""),
          emptyDescription: localize(record.emptyDescription, ""),
          hideToolbar: record.hideToolbar,
          createCommandId: record.createRow?.commandId,
          createRow: toCreateRowConfig(record, localize),
          ...body,
          forPlacement: (binding: KanbanRendererPlacementBinding) => createBody(binding.resource),
          getRowContextMenuActions: toRowContextMenuActions(
            context,
            record,
            adapter,
            localize,
            resolveRowActionResource,
          ),
        },
      }),
    );
  }

  return {
    dispose() {
      for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
    },
  };
};
