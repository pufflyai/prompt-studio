import type { CommandExecutionResult } from "@pstdio/sdk/api";
import { text } from "pst-extensions/workbench";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { TreeAction, TreeContext } from "../../model";
import type { InternalWorkbenchExtensionMetadata } from "../host/internal-workbench-extension-metadata";
import { executeWorkbenchExtensionCommand } from "../host/workbench-extension-command";
import type {
  ExtensionTreeNode,
  ExtensionTreeRendererRecord,
  ExtensionTreeResource,
  ExtensionTreeSection,
} from "./tree-renderer-contribution-types";
import type { RegisterWorkbenchExtensionTreeRenderersInput } from "./tree-renderer-contributions";

export const toActionParams = (params: unknown, fallback: Record<string, unknown> | undefined) => {
  if (params && typeof params === "object" && !Array.isArray(params)) return params as Record<string, unknown>;
  return fallback;
};
export const toRecordParams = (params: object | undefined) =>
  params && !Array.isArray(params) ? (params as Record<string, unknown>) : undefined;

export const isTreeSectionArray = (value: unknown): value is ExtensionTreeSection[] =>
  Array.isArray(value) && value.every((section) => section && typeof section === "object" && "nodes" in section);
export const isTreeNodeArray = (value: unknown): value is ExtensionTreeNode[] =>
  Array.isArray(value) && value.every((node) => node && typeof node === "object" && "id" in node);

const slotContext = (input: {
  modeId?: string;
  projectId: string;
  resource?: ExtensionTreeResource;
  treeId: string;
}) => ({
  id: input.treeId,
  kind: "renderer" as const,
  context: {
    projectId: input.projectId,
    treeId: input.treeId,
    ...(input.modeId ? { modeId: input.modeId } : {}),
    ...(input.resource ? { resourceType: input.resource.type, resourceId: input.resource.id } : {}),
  },
});
export const createQueryParams = (
  input: RegisterWorkbenchExtensionTreeRenderersInput,
  record: ExtensionTreeRendererRecord,
  ctx: TreeContext,
  node?: ExtensionTreeNode,
) => {
  const resource = ctx.resource;
  const modeId = input.workbench.modes.getActiveModeId();
  return {
    renderer: {
      rendererId: record.id,
      ...(ctx.pageParams ? { pageParams: ctx.pageParams } : {}),
      projectId: input.projectId,
      ...(modeId ? { modeId } : {}),
      ...(resource ? { resource } : {}),
      invocation: { placement: "visible" },
    },
    state: ctx.state,
    ...(ctx.filter ? { filter: ctx.filter } : {}),
    ...(node ? { node } : {}),
  };
};
export const executeCallback = async (
  input: RegisterWorkbenchExtensionTreeRenderersInput,
  record: ExtensionTreeRendererRecord,
  commandId: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
) => {
  const renderer = params.renderer as
    | {
        modeId?: string;
        resource?: ExtensionTreeResource;
      }
    | undefined;
  const resource = renderer?.resource;
  return executeWorkbenchExtensionCommand(input, commandId, {
    params,
    signal,
    resource,
    slot: slotContext({
      modeId: renderer?.modeId,
      projectId: input.projectId,
      resource,
      treeId: record.id,
    }),
  });
};
export const executeTreeActionCommand = async (
  input: RegisterWorkbenchExtensionTreeRenderersInput,
  record: ExtensionTreeRendererRecord,
  commandId: string,
  params: Record<string, unknown> | undefined,
  resource: ExtensionTreeResource | undefined,
  onAdmitted?: () => void,
  confirmed?: true,
) => {
  const modeId = input.workbench.modes.getActiveModeId();
  const rendererParams = {
    ...(params ?? {}),
    renderer: {
      rendererId: record.id,
      projectId: input.projectId,
      ...(modeId ? { modeId } : {}),
      ...(resource ? { resource } : {}),
      invocation: { placement: "visible" },
    },
  };
  let refreshedByEvent = false;
  const value = await executeWorkbenchExtensionCommand(
    {
      ...input,
      executeCommand: async (id, body, signal) => {
        const response = await input.executeCommand(id, body, signal);
        if (id === commandId && input.publishesCommandRefreshEvents && record.refreshEventIds?.length) {
          const result = response as Partial<CommandExecutionResult> | undefined;
          const events = result?.events ?? result?.eventIds?.map((id) => ({ id, projectId: undefined }));
          refreshedByEvent = Boolean(
            result?.outcome?.ok &&
              events?.some(
                (event) =>
                  (!event.projectId || event.projectId === input.projectId) &&
                  record.refreshEventIds?.includes(event.id),
              ),
          );
        }
        return response;
      },
    },
    commandId,
    {
      params: rendererParams,
      resource,
      foreground: true,
      onAdmitted,
      confirmed,
      slot: slotContext({ modeId, projectId: input.projectId, resource, treeId: record.id }),
      metadata: { treeId: record.id },
    },
  );
  return { value, refreshedByEvent };
};

const namedInBatch = 5;

/** Ask once, then delete each row in order. A retry after a failure continues with the rows that are left. */
const executeTreeDeleteBatch = async (
  input: RegisterWorkbenchExtensionTreeRenderersInput,
  record: ExtensionTreeRendererRecord,
  command: InternalWorkbenchExtensionMetadata["commands"][number],
  rows: Record<string, unknown>[],
  resource: ExtensionTreeResource | undefined,
  refresh: () => void,
) => {
  const remaining = [...rows];
  const subjectParam = command.confirmation?.subjectParam;
  const names = rows.flatMap((params) => {
    const name = subjectParam ? params[subjectParam] : undefined;
    return typeof name === "string" ? [name] : [];
  });
  const hidden = names.length - namedInBatch;
  const items = names.slice(0, namedInBatch).join(", ") + (hidden > 0 ? ` +${hidden}` : "");
  await input.workbench.commandPalette.requestConfirmation(workbenchText("deleteItems", { count: rows.length }), {
    description: workbenchText("deleteItemsDescription", { items }),
    buttonLabel: text(command.confirmation?.buttonLabel, workbenchText("delete")),
    onConfirm: async () => {
      let stale = false;
      try {
        while (remaining.length > 0) {
          const { refreshedByEvent } = await executeTreeActionCommand(
            input,
            record,
            command.id,
            remaining[0],
            resource,
            undefined,
            true,
          );
          stale ||= !refreshedByEvent;
          remaining.shift();
        }
      } finally {
        if (stale) refresh();
      }
    },
  });
};

/**
 * Delete several rows with one question. Only for commands whose whole effect is the declared delete of a named
 * subject. A row with its own resource is left out, because one invocation cannot stand for another's resource.
 */
export const treeBatchDelete = (
  input: RegisterWorkbenchExtensionTreeRenderersInput,
  record: ExtensionTreeRendererRecord,
  command: InternalWorkbenchExtensionMetadata["commands"][number],
  node: ExtensionTreeNode | undefined,
  ctx: TreeContext,
): TreeAction["batchDelete"] => {
  if (command.confirmation?.kind !== "delete" || !command.confirmation.subjectParam || node?.resource) return;
  if (command.resourceMutation || command.requiresOwnerConfirmation) return;
  return {
    commandId: command.id,
    run: (rows, execution) =>
      executeTreeDeleteBatch(
        input,
        record,
        command,
        rows.map((params) => toActionParams(params, undefined) ?? {}),
        execution?.resource,
        ctx.refresh,
      ),
  };
};
