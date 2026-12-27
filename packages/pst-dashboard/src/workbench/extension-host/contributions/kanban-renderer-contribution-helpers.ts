import type {
  CollectionPage,
  PageParams,
  KanbanRendererBoardColumnConfig as WireBoardColumnConfig,
  NavigationTarget as WireNavigationTarget,
} from "@pstdio/sdk/extensions";
import { deriveMarkdownTitle, isActionLayout } from "@pstdio/sdk/extensions";
import type { WorkbenchExtensionKanbanRendererRecord } from "pst-api-contracts";
import { createElement } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { KanbanRendererCreateField, KanbanRendererCreateFieldType, ResourceRef } from "../../model";
import { createWorkbenchStore } from "../../model/shared/store/workbench-store";
import { WorkbenchIcon } from "../../public/react";
import type {
  ReactAttributeDescriptor as AttributeDescriptor,
  ReactKanbanRendererContribution as KanbanRendererContribution,
} from "../../renderers/kanban/kanban-presentation";
import {
  createExtensionSlot,
  type ExecuteWorkbenchExtensionCommandInput,
  executeWorkbenchExtensionCommand,
  type WorkbenchExtensionCommandContext,
} from "../host/workbench-extension-command";
export type KanbanRendererRow = Awaited<ReturnType<KanbanRendererContribution["executeQuery"]>>[number];
export type RowAction = NonNullable<WorkbenchExtensionKanbanRendererRecord["rowActions"]>[number];
export type QueryResult = {
  page?: CollectionPage;
  attributes?: WorkbenchExtensionKanbanRendererRecord["attributes"];
  boardColumnConfigs?: Record<string, WireBoardColumnConfig>;
  rows?: unknown[];
};
export type Localizer = (value: unknown, fallback?: string) => string;
export interface MutableAttributeSource {
  source: KanbanRendererContribution["attributes"];
  set(attributes: WorkbenchExtensionKanbanRendererRecord["attributes"] | undefined): void;
  resolve(attributes: WorkbenchExtensionKanbanRendererRecord["attributes"] | undefined): AttributeDescriptor[];
}
type UnknownDisplayReporter = (attributeId: string, kind: string) => void;
export const isQueryResult = (value: unknown): value is QueryResult =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const resolveDisplay = (
  display: NonNullable<WorkbenchExtensionKanbanRendererRecord["attributes"]>[number]["display"],
): AttributeDescriptor["display"] => {
  if (display?.kind === "badge-list" && typeof display.itemsAttributeId === "string")
    return { kind: "badge-list", itemsAttributeId: display.itemsAttributeId };
  if (display?.kind !== "text") return undefined;
  const { position, width } = display as { position?: unknown; width?: unknown };
  return {
    kind: "text",
    position: position === "lead" || position === "title" ? position : "end",
    width: typeof width === "number" ? width : undefined,
  };
};

const localizeAttributes = (
  record: WorkbenchExtensionKanbanRendererRecord,
  attributes: WorkbenchExtensionKanbanRendererRecord["attributes"] | undefined,
  localize: Localizer,
  decorate: (record: WorkbenchExtensionKanbanRendererRecord, attribute: AttributeDescriptor) => AttributeDescriptor,
  reportUnknownDisplay?: UnknownDisplayReporter,
  openNote?: (target: WireNavigationTarget) => void,
): AttributeDescriptor[] =>
  (attributes ?? []).map((attribute) => {
    const display = attribute.display;
    const knownDisplay = resolveDisplay(display);
    if (display && !knownDisplay) reportUnknownDisplay?.(attribute.id, display.kind);
    const resolveType = () => {
      const { type } = attribute;
      if (type.kind !== "enum" && type.kind !== "enum-multi") return type;
      return {
        ...type,
        options: Array.isArray(type.options)
          ? type.options.map((option) => ({
              ...option,
              label: localize(option.label, option.value),
              note: option.note ? localize(option.note) : undefined,
              onNoteClick: option.noteAction && openNote ? () => openNote(option.noteAction!) : undefined,
              contextMenuActions: option.contextMenuActions?.map((item) => ({
                id: item.id,
                label: localize(item.label, item.id),
                ...(item.icon && { icon: createElement(WorkbenchIcon, { name: item.icon, size: 16 }) }),
                ...(isActionLayout(item.actionLayout) && { actionLayout: item.actionLayout }),
                disabled: item.disabled,
                onAction: () => openNote?.(item.action),
              })),
            }))
          : type.options,
      };
    };
    const base: AttributeDescriptor = {
      ...attribute,
      label: localize(attribute.label, attribute.id),
      type: resolveType(),
      display: knownDisplay,
    };
    return decorate(record, base);
  });
export const createMutableAttributeSource = (
  record: WorkbenchExtensionKanbanRendererRecord,
  initial: WorkbenchExtensionKanbanRendererRecord["attributes"] | undefined,
  localize: Localizer,
  decorate: (record: WorkbenchExtensionKanbanRendererRecord, attribute: AttributeDescriptor) => AttributeDescriptor,
  reportUnknownDisplay?: UnknownDisplayReporter,
  openNote?: (target: WireNavigationTarget) => void,
): MutableAttributeSource => {
  const projection = createWorkbenchStore({
    name: "extension.kanban-attributes",
    initialState: {
      attributes: localizeAttributes(record, initial, localize, decorate, reportUnknownDisplay, openNote),
    },
  });
  let signature = JSON.stringify(initial);
  return {
    source: {
      getSnapshot: () => projection.getState().attributes,
      subscribe: (listener) => projection.subscribeSelector((state) => state.attributes, listener),
    },
    resolve(attributes) {
      if (JSON.stringify(attributes) === signature) return projection.getState().attributes;
      return localizeAttributes(record, attributes, localize, decorate, reportUnknownDisplay, openNote);
    },
    set(attributes) {
      const nextSignature = JSON.stringify(attributes);
      if (nextSignature === signature) return;
      signature = nextSignature;
      projection.setState(
        { attributes: localizeAttributes(record, attributes, localize, decorate, reportUnknownDisplay, openNote) },
        false,
        "setAttributes",
      );
    },
  };
};
const isExtensionResource = (resource: unknown): resource is ResourceRef =>
  Boolean(
    resource &&
      typeof resource === "object" &&
      typeof (
        resource as {
          type?: unknown;
        }
      ).type === "string" &&
      typeof (
        resource as {
          id?: unknown;
        }
      ).id === "string",
  );
export const defaultResolveRowResource = (_: WorkbenchExtensionKanbanRendererRecord, row: KanbanRendererRow) => {
  const { resource } = row;
  if (isExtensionResource(resource)) return resource;
  return undefined;
};
export const defaultResolveRowActionResource = (
  record: WorkbenchExtensionKanbanRendererRecord,
  row: KanbanRendererRow,
) => {
  const fromRow = defaultResolveRowResource(record, row);
  if (fromRow) return fromRow;
  if (!record.resourceKind) return undefined;
  return {
    type: record.resourceKind,
    id: row.id,
    label: row.title,
  };
};
export const toWorkbenchRow = (row: unknown, resolveResource: (row: KanbanRendererRow) => ResourceRef | undefined) => {
  const candidate = row as KanbanRendererRow;
  const resource = resolveResource(candidate);
  return resource === undefined ? candidate : ({ ...candidate, resource } as KanbanRendererRow);
};
export const mergeParams = (...items: Array<Record<string, unknown> | undefined>) =>
  Object.assign({}, ...items.filter((item): item is Record<string, unknown> => Boolean(item)));
const asParams = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const hasCommandParameters = (params: Record<string, unknown> | undefined) => Object.keys(params ?? {}).length > 0;
const CREATE_FIELD_TYPES: ReadonlySet<string> = new Set<KanbanRendererCreateFieldType>([
  "text",
  "longtext",
  "markdown",
  "number",
  "boolean",
  "select",
  "multi-select",
  "files",
]);
const toCreateField = (
  id: string,
  descriptor: NonNullable<NonNullable<WorkbenchExtensionKanbanRendererRecord["createRow"]>["params"]>[string],
  localize: Localizer,
): KanbanRendererCreateField | undefined => {
  if (!CREATE_FIELD_TYPES.has(descriptor.type)) return undefined;
  const options =
    "options" in descriptor && Array.isArray(descriptor.options)
      ? (descriptor.options as Array<{
          value: string;
          label: string;
          icon?: string;
        }>)
      : [];
  const optional = descriptor as {
    placeholder?: unknown;
    multiple?: unknown;
    accept?: unknown;
  };
  return {
    id,
    label: localize(descriptor.label, id),
    description: descriptor.description === undefined ? undefined : localize(descriptor.description),
    placeholder: optional.placeholder === undefined ? undefined : localize(optional.placeholder),
    type: descriptor.type as KanbanRendererCreateFieldType,
    required: descriptor.required === true,
    defaultValue: descriptor.defaultValue,
    options:
      descriptor.type === "select" || descriptor.type === "multi-select"
        ? options.map((option) => ({
            value: option.value,
            label: localize(option.label, option.value),
            icon: option.icon,
          }))
        : undefined,
    multiple: descriptor.type === "files" ? optional.multiple !== false : undefined,
    accept: descriptor.type === "files" && typeof optional.accept === "string" ? optional.accept : undefined,
  };
};
export const toCreateFields = (record: WorkbenchExtensionKanbanRendererRecord, localize: Localizer) =>
  Object.entries(record.createRow?.params ?? {}).flatMap(([id, descriptor]) => {
    const field = toCreateField(id, descriptor, localize);
    return field ? [field] : [];
  });
const createKanbanRendererSlot = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
) =>
  createExtensionSlot({
    id: record.id,
    kind: "kanbanRenderer",
    projectId: context.projectId,
    context: { kanbanRendererId: record.id },
  });
export const prepareKanbanCreationFeedback = (
  submission: import("../../model/registries/renderers/kanban-renderer-registry").KanbanRendererCreateRequest,
): import("../host/workbench-create-operation").CreateOperationFeedback => {
  const { originatingRead, columnId, values, openCreatedRow } = submission;
  const { title, content } = values;
  const label =
    typeof title === "string"
      ? title
      : deriveMarkdownTitle(typeof content === "string" ? content : "", workbenchText("newItem"));
  return {
    onAdmitted: submission.onAdmitted,
    onDiscard: submission.onDiscard,
    originatingRead,
    board:
      originatingRead && columnId
        ? { viewKey: originatingRead.key, columnId, title: label, openCreatedRow: openCreatedRow !== false }
        : undefined,
  };
};

export const executeKanbanRendererCommand = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  commandId: string,
  params: Record<string, unknown>,
  resource?: ResourceRef,
  options?: Pick<
    ExecuteWorkbenchExtensionCommandInput,
    "signal" | "requireReadOnly" | "createFeedback" | "isViewerCurrent"
  > & {
    pageParams?: PageParams;
  },
) => {
  const commandResource = resource ?? context.workbench.getPrimaryResource();
  const { pageParams, ...invocation } = options ?? {};
  return executeWorkbenchExtensionCommand(context, commandId, {
    ...invocation,
    params: {
      renderer: {
        rendererId: record.id,
        ...(pageParams ? { pageParams } : {}),
        projectId: context.projectId,
        ...(commandResource ? { resource: commandResource } : {}),
        invocation: { placement: "visible" },
      },
      ...params,
    },
    resource: commandResource,
    slot: createKanbanRendererSlot(context, record),
    metadata: { kanbanRendererId: record.id },
  });
};
const kanbanRendererRowActionCommandId = (record: WorkbenchExtensionKanbanRendererRecord, action: RowAction) =>
  `workbench.extension.kanbanRenderer.${record.id}.rowAction.${action.id}`;
export const registerRowActionCommands = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  localize: Localizer,
) =>
  (record.rowActions ?? []).map((action) => {
    const target = context.workbench.commands.getCommand(action.commandId)?.command;
    return context.workbench.commands.registerCommand(
      {
        id: kanbanRendererRowActionCommandId(record, action),
        label: localize(action.label, action.id),
        icon: action.icon,
        params: target?.params,
      },
      {
        execute: (args, executionContext) =>
          executeKanbanRendererCommand(
            context,
            record,
            action.commandId,
            mergeParams(asParams(args)),
            executionContext?.resource,
          ),
      },
    );
  });
export const runDefaultRowAction = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  action: RowAction,
  row: KanbanRendererRow,
  resource: ResourceRef | undefined,
  localize: Localizer,
) => {
  const commandId = kanbanRendererRowActionCommandId(record, action);
  const command = context.workbench.commands.getCommand(commandId);
  const args = { rowId: row.id };
  const executionContext = resource ? { resource } : undefined;
  const label = localize(action.label, action.id);
  if (command && hasCommandParameters(command.command.params)) {
    context.workbench.commandPalette.requestParams({ record: command, label, args, context: executionContext });
    return Promise.resolve();
  }
  if (command)
    return context.workbench.commands.executeCommand(command.command.id, args, executionContext).then(() => undefined);
  return executeKanbanRendererCommand(context, record, action.commandId, args, resource).then(() => undefined);
};
