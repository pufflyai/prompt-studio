import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import type { WorkbenchPanelRenderInput } from "../../model";
import {
  type ExecuteWorkbenchExtensionCommandInput,
  executeWorkbenchExtensionCommand,
} from "../host/workbench-extension-command";
import type { RegisterWorkbenchExtensionContributionsInput } from "../host/workbench-extension-host-types";
import { captureRequiredChatWork } from "./chat-required-work";

export const createChatCommandBinding = (
  input: RegisterWorkbenchExtensionContributionsInput,
  render: WorkbenchPanelRenderInput,
  viewId: string,
  draftKey: string,
  draftClientId: string,
  created: (
    params: Record<string, unknown>,
    resource: NonNullable<WorkbenchPanelRenderInput["instance"]["resource"]>,
  ) => void,
  replace: (params: Record<string, unknown>) => ExecuteWorkbenchExtensionCommandInput["onViewerReplace"],
) => {
  const resource = render.instance.resource;
  const renderer = {
    rendererId: viewId,
    projectId: input.projectId,
    resource,
    pageParams: render.instance.pageContext?.params,
    modeId: input.workbench.modes.getActiveModeId(),
    invocation: { placement: "visible" },
  };
  const slot = { id: viewId, kind: "renderer" as const, context: { projectId: input.projectId, rendererId: viewId } };
  const run = (commandId: string, params: Record<string, unknown>, signal?: AbortSignal) => {
    const origin =
      viewId === contributionRefId(sessionBrowser.views.conversation) &&
      (params.action as { type?: string } | undefined)?.type === "submit"
        ? input.captureChatContext?.(render.workbench, render.instance.instanceId)
        : undefined;
    return executeWorkbenchExtensionCommand(input, commandId, {
      params: { renderer, draftKey, draftClientId, ...params },
      resource,
      slot,
      signal,
      placement: render.instance.placementIdentity,
      metadata: origin ? { workbenchOrigin: origin } : undefined,
      onReplacementResult: (resource) => created(params, resource),
      onViewerReplace: replace(params),
    });
  };
  const required = captureRequiredChatWork(render.workbench);
  return {
    renderer,
    slot,
    draftClientId,
    run,
    captureRequired: required.capture,
    required: (commandId: string, params: Record<string, unknown>) => required.run(() => run(commandId, params)),
  };
};
