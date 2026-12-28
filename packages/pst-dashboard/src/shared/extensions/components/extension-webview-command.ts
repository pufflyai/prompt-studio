import type { ResourceRef } from "@pstdio/sdk/extensions";
import {
  captureWebviewPresentation,
  createExtensionSlot,
  type ExtensionWebviewHostAdapters,
  executeWorkbenchExtensionCommandResponse,
  isWorkbenchWebviewReadCommand,
  runWorkbenchWebviewCommandOperation,
} from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";
import type { PlacementIdentity } from "../../../workbench/model/registries/layout/placement-identity";

interface ExtensionCommandInput {
  commandId: string;
  params?: Record<string, unknown>;
  resource?: ResourceRef;
  workspaceId?: string;
  metadata?: Record<string, unknown>;
  requireReadOnly?: true;
  ownerConfirmed?: true;
  slot?: import("@pstdio/sdk/api").CommandExecuteRequest["slot"];
}
interface ExecuteWebviewCommandInput extends ExtensionCommandInput {
  placement?: PlacementIdentity;
  isViewerCurrent?(): boolean;
  onNavigationCommit?(): void;
  captureFrameVisibility?(): () => boolean;
  executeExtensionCommand: (
    input: ExtensionCommandInput,
    signal?: AbortSignal,
    canPresent?: () => boolean,
  ) => Promise<unknown>;
  declarations?: Parameters<typeof runWorkbenchWebviewCommandOperation>[0]["metadata"];
  trackOperation?: false;
  signal?: AbortSignal;
  workbench?: WorkbenchCore;
  projectId?: string;
}
export const executeWebviewCommand = async (input: ExecuteWebviewCommandInput) => {
  const { commandId, executeExtensionCommand, metadata, params, workspaceId, resource, slot, workbench } = input;
  const isRead = isWorkbenchWebviewReadCommand(commandId, input.declarations);
  const isViewerCurrent =
    input.isViewerCurrent ??
    (isRead ? workbench?.viewers.captureDataContext(input.placement).isViewerCurrent : undefined);
  if (isViewerCurrent?.() === false) throw new Error("The calling viewer is no longer open");
  const isExtensionCommand = commandId.includes(".command.");
  if (!isExtensionCommand && workbench?.commands.getCommand(commandId)) {
    const value = await workbench.commands.executeCommand(commandId, params, {
      resource,
      signal: input.signal,
      placement: input.placement,
      projectId: input.projectId,
      isViewerCurrent: input.isViewerCurrent,
    });
    return { commandId, extensionId: "pstdio", eventIds: [], outcome: { ok: true, status: "success", value } };
  }
  const execute = async (
    signal?: AbortSignal,
    canPresent?: () => boolean,
    approved?: import("@pstdio/sdk/api").CommandExecuteRequest,
  ) => {
    const response = await executeExtensionCommand(
      {
        commandId,
        ...(approved ?? { metadata, params, workspaceId, resource, slot }),
        ...(isRead ? { requireReadOnly: true } : {}),
      },
      signal,
      canPresent,
    );
    if (isRead && isViewerCurrent?.() === false) throw new Error("The calling viewer is no longer open");
    return response;
  };
  const projectId = input.projectId;
  if (workbench && projectId) {
    const presentation = isRead ? captureWebviewPresentation(workbench, input.placement) : undefined;
    const isFramePresented = isRead ? input.captureFrameVisibility?.() : undefined;
    const canPresent = () =>
      isViewerCurrent?.() !== false && presentation?.isCurrent() !== false && isFramePresented?.() !== false;
    const dispose = () => presentation?.dispose();
    input.signal?.addEventListener("abort", dispose, { once: true });
    const dispatch = (signal?: AbortSignal) =>
      executeWorkbenchExtensionCommandResponse(
        {
          projectId,
          workbench,
          metadata: input.declarations,
          executeCommand: (_id, body, commandSignal) =>
            execute(commandSignal, isRead ? canPresent : undefined, body.ownerConfirmed ? body : undefined),
        },
        commandId,
        {
          placement: input.placement,
          signal,
          metadata,
          params,
          workspaceId,
          resource,
          slot,
          isViewerCurrent: isRead ? canPresent : input.isViewerCurrent,
          onNavigationCommit: input.onNavigationCommit,
        },
      );
    try {
      if (input.trackOperation === false) return await dispatch(input.signal);
      return await runWorkbenchWebviewCommandOperation({
        workbench,
        projectId,
        resource,
        request: { commandId, params, resource },
        metadata: input.declarations,
        signal: input.signal,
        execute: dispatch,
      });
    } finally {
      input.signal?.removeEventListener("abort", dispose);
      dispose();
    }
  }
  return execute(input.signal);
};

export const webviewCommandSlot = (input: {
  projectId?: string;
  webviewId: string;
  slotKind?: "panel" | "settings";
}) =>
  input.projectId
    ? createExtensionSlot({
        id: input.webviewId,
        kind: input.slotKind ?? "panel",
        projectId: input.projectId,
        context: { panelId: input.webviewId },
      })
    : undefined;

export const createFrameCommandAdapters = (input: {
  workbench?: WorkbenchCore;
  projectId?: string;
  placement?: PlacementIdentity;
  resource?: ResourceRef;
  slot?: ExtensionCommandInput["slot"];
  declarations(): ExecuteWebviewCommandInput["declarations"];
  captureFrameVisibility?: ExecuteWebviewCommandInput["captureFrameVisibility"];
  execute: ExecuteWebviewCommandInput["executeExtensionCommand"];
  clearError(): void;
}) => {
  const invoke =
    (trackOperation?: false): NonNullable<ExtensionWebviewHostAdapters["executeCommand"]> =>
    (request, signal, invocation) => {
      input.clearError();
      return executeWebviewCommand({
        ...request,
        signal,
        resource: request.resource ?? input.resource,
        placement: input.placement,
        isViewerCurrent: invocation?.isViewerCurrent,
        onNavigationCommit: invocation?.onNavigationCommit,
        captureFrameVisibility: input.captureFrameVisibility,
        slot: input.slot,
        workbench: input.workbench,
        projectId: input.projectId,
        declarations: input.declarations(),
        executeExtensionCommand: input.execute,
        trackOperation,
      });
    };
  return { executeCommand: invoke(), executeEditingCommand: invoke(false) };
};
