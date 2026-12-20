import type { CommandExecutionResult } from "@pstdio/sdk/api";
import type { TreeContext } from "../../model";
import { executeWorkbenchExtensionCommand } from "../host/workbench-extension-command";
import type {
  ExtensionTreeNode,
  ExtensionTreeRendererRecord,
  ExtensionTreeResource,
} from "./tree-renderer-contribution-types";
import type { RegisterWorkbenchExtensionTreeRenderersInput } from "./tree-renderer-contributions";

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
      slot: slotContext({ modeId, projectId: input.projectId, resource, treeId: record.id }),
      metadata: { treeId: record.id },
    },
  );
  return { value, refreshedByEvent };
};
