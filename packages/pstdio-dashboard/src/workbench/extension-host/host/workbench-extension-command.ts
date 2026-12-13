import type { CommandExecuteRequest, CommandExecutionResult, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { NavigationTarget, PlacementIdentity } from "@pstdio/sdk/extensions";
import { text } from "pstdio-extensions/workbench";
import { workbenchText } from "@/workbench/model/shared/localization";
import type {
  ResourceRef,
  WorkbenchCommandExecutionContext,
  WorkbenchModuleContext,
  WorkbenchPanelRegion,
} from "../../model";
import { activeMainTrayScope } from "../../model/controllers/page-runtime/page-main-scope";
import { resolveCommandResourceParams } from "../../model/registries/commands/command-resource-params";
import type { WorkbenchOperations } from "../../model/registries/mutations/operations";
import type { MainAddNavigation } from "../../model/registries/navigation/navigation-registry";
import { isPageContent } from "../../model/registries/pages/page-main";
import { applyCommandClipboard } from "./command-clipboard";
import { unwrapCommandValue } from "./command-response";
import { toWorkbenchNavigationTarget } from "./extension-navigation-target";
import { checkExactGateLaunch, readAndSettleGateLaunch } from "./planner-gate-launch-check";
import { plannerGateLaunch, plannerGateLaunchCheck, runWorkbenchCommandOperation } from "./workbench-command-operation";
import { type CreateOperationFeedback, runCreateOperation } from "./workbench-create-operation";
import { resolveWorkbenchResourceMutation, runResourceMutation } from "./workbench-resource-mutation";
export interface WorkbenchExtensionCommandContext {
  metadata?: Pick<WorkbenchExtensionMetadata, "commands">;
  createCommandIds?: ReadonlySet<string>;
  operations?: WorkbenchOperations;
  executeCommand(commandId: string, body: CommandExecuteRequest, signal?: AbortSignal): Promise<unknown> | unknown;
  prepareCommandArgs?(
    commandId: string,
    args: unknown,
    context?: WorkbenchCommandExecutionContext,
    onArgsChange?: (args: unknown) => void,
  ): Promise<unknown> | unknown;
  projectId: string;
  workbench: WorkbenchModuleContext;
}
export interface ExecuteWorkbenchExtensionCommandInput {
  onViewerReplace?(resource: ResourceRef, value: unknown): void;
  onNavigationCommit?(): void;
  onAdmitted?(): void;
  createFeedback?: CreateOperationFeedback;
  removalVersion?: number;
  isViewerCurrent?(): boolean;
  placement?: PlacementIdentity;
  region?: WorkbenchPanelRegion;
  source?: WorkbenchCommandExecutionContext["source"];
  mainAdd?: MainAddNavigation;
  workspaceId?: string;
  signal?: AbortSignal;
  metadata?: Record<string, unknown>;
  foreground?: true;
  params?: Record<string, unknown>;
  resource?: ResourceRef;
  slot?: CommandExecuteRequest["slot"];
}
export const createExtensionSlot = (input: {
  context?: Record<string, unknown>;
  id: string;
  kind: NonNullable<CommandExecuteRequest["slot"]>["kind"];
  projectId: string;
}) => ({
  id: input.id,
  kind: input.kind,
  context: { projectId: input.projectId, ...(input.context ?? {}) },
});
// Command callbacks do not receive private placement identity. A returned viewer
// page is a destination hint for captured Main; panels keep their binding. Core
// from/current-viewer checks still apply after this presentation-only adaptation.
const commandViewerTarget = (
  target: NavigationTarget,
  viewer: PlacementIdentity | undefined,
  pages: WorkbenchModuleContext["pages"],
) => {
  if (target.kind !== "viewer" || !target.page || !viewer) return target;
  if (viewer.kind === "page" && isPageContent(pages.getPage(viewer.pageId), viewer)) return target;
  const { page: _mainPage, ...panelTarget } = target;
  return panelTarget;
};

const confirmOwnerAction = async (
  palette: WorkbenchModuleContext["commandPalette"] | undefined,
  command: WorkbenchExtensionMetadata["commands"][number],
  body: CommandExecuteRequest,
  signal?: AbortSignal,
) => {
  const confirmed = await palette?.requestConfirmation(text(command.title, command.id), {
    signal,
    buttonLabel: text(command.title, command.id),
    description: JSON.stringify(
      { params: body.params, resource: body.resource, workspaceId: body.workspaceId },
      null,
      2,
    ),
  });
  if (confirmed && !signal?.aborted) return;
  return {
    commandId: command.id,
    extensionId: command.extensionId,
    outcome: { ok: false, status: "rejected", code: "owner_confirmation_required", reason: "Action not confirmed." },
  } satisfies CommandExecutionResult;
};

const commandBody = (projectId: string, input: ExecuteWorkbenchExtensionCommandInput): CommandExecuteRequest => ({
  projectId,
  workspaceId: input.workspaceId,
  params: input.params,
  resource: input.resource,
  slot: input.slot,
  source: "dashboard",
  metadata: input.metadata,
});

const captureMainAddTray = (
  pages: WorkbenchModuleContext["pages"],
  input: ExecuteWorkbenchExtensionCommandInput,
): MainAddNavigation | undefined => {
  if (input.mainAdd) return input.mainAdd;
  if (input.source !== "panel-add" || input.region !== "main") return;
  const initial = activeMainTrayScope(pages.store.getState());
  let current = initial;
  return {
    isCurrent: () => activeMainTrayScope(pages.store.getState()) === current,
    trayAction: () => (current === initial ? "panel-add" : undefined),
    accept(opened: unknown) {
      // Continue from the committed location if it still owns Main after navigation observers run.
      if (
        opened &&
        typeof opened === "object" &&
        "ok" in opened &&
        opened.ok === true &&
        "location" in opened &&
        opened.location === pages.store.getState().location
      ) {
        current = activeMainTrayScope(pages.store.getState());
      }
    },
  };
};

const commandPlacement = (
  target: NavigationTarget,
  input: ExecuteWorkbenchExtensionCommandInput,
  addTray?: MainAddNavigation,
) => {
  const trayAction = addTray ? addTray.trayAction() : input.source;
  // Compound Main Add resolves its placement per step. Later steps may leave the receiving tray.
  const region = addTray && (!trayAction || target.kind === "compound") ? undefined : input.region;
  return { region, trayAction, trayRegion: input.region };
};

export const executeWorkbenchExtensionCommandResponse = async (
  context: Pick<WorkbenchExtensionCommandContext, "executeCommand" | "projectId" | "metadata"> & {
    workbench: Pick<WorkbenchModuleContext, "navigation" | "notifications" | "resources" | "viewers" | "pages"> &
      Partial<Pick<WorkbenchModuleContext, "commands" | "commandPalette">>;
  },
  commandId: string,
  input: ExecuteWorkbenchExtensionCommandInput = {},
) => {
  const { pages } = context.workbench;
  const addTray = captureMainAddTray(pages, input);
  const declaredCommand = context.metadata?.commands.find((candidate) => candidate.id === commandId);
  const command = declaredCommand ?? context.workbench.commands?.getCommand(commandId)?.command;
  let body = commandBody(context.projectId, input);
  if (declaredCommand?.requiresOwnerConfirmation) {
    body = structuredClone(body);
    const rejected = await confirmOwnerAction(context.workbench.commandPalette, declaredCommand, body, input.signal);
    if (rejected) return rejected;
    body.ownerConfirmed = true;
  }
  const captured = context.workbench.viewers.captureContext(input.placement);
  const invocation = {
    ...captured,
    mainAdd: addTray,
    onNavigationCommit: input.onNavigationCommit,
    removalVersion: input.removalVersion ?? captured.removalVersion,
    isViewerCurrent: input.isViewerCurrent ?? captured.isViewerCurrent,
  };
  const reportNavigationError = context.workbench.notifications.captureActionError(workbenchText("openCommandResult"));
  const pendingResponse = Promise.resolve(context.executeCommand(commandId, body, input.signal));
  // Start writing before awaiting the remote command, while the selecting gesture is active.
  const response = await (command?.copyResultToClipboard
    ? applyCommandClipboard({
        response: pendingResponse,
        mutating: declaredCommand?.mutating,
        signal: input.signal,
        isViewerCurrent: invocation.isViewerCurrent,
        reportError: context.workbench.notifications.captureActionError("Copy command result"),
      })
    : pendingResponse);
  const outcome = (response as Partial<CommandExecutionResult> | undefined)?.outcome;
  if (outcome?.status === "success") {
    for (const target of outcome.navigationRequests ?? []) {
      if (input.signal?.aborted || addTray?.isCurrent() === false) break;
      try {
        const navigationTarget = commandViewerTarget(target, captured.viewer, pages);
        const placement = commandPlacement(navigationTarget, input, addTray);
        const [opened] = await context.workbench.navigation.openTarget(
          toWorkbenchNavigationTarget(navigationTarget, { region: placement.region }),
          {
            ...invocation,
            trayAction: placement.trayAction,
            trayRegion: placement.trayRegion,
            onViewerReplace: (resource) => input.onViewerReplace?.(resource, outcome.value),
            projectId: context.projectId,
          },
        );
        addTray?.accept(opened);
      } catch (error) {
        reportNavigationError(error);
      }
    }
  }
  return response;
};
export const executeWorkbenchExtensionCommand = async (
  context: WorkbenchExtensionCommandContext,
  commandId: string,
  input: ExecuteWorkbenchExtensionCommandInput = {},
) => {
  const mainAdd = captureMainAddTray(context.workbench.pages, input);
  const command = context.metadata?.commands.find((candidate) => candidate.id === commandId);
  const resolved = command
    ? { ...resolveCommandResourceParams(command.params, input.params, { resource: input.resource }), ...input.params }
    : input.params;
  const provided = command?.confirmation ? { ...resolved, [command.confirmation.confirmedParam]: true } : resolved;
  const hasGateCheck = context.metadata?.commands.some(
    (record) => record.id === plannerGateLaunchCheck && record.extensionId === "pstdio.planner",
  );
  const trackGate = hasGateCheck && command?.id === plannerGateLaunch && command.extensionId === "pstdio.planner";
  const params =
    trackGate && typeof provided?.ticket === "string"
      ? { ...provided, attemptId: provided.attemptId ?? crypto.randomUUID() }
      : provided;
  const send = async (signal?: AbortSignal, id = commandId, bodyParams = params) =>
    unwrapCommandValue(
      await executeWorkbenchExtensionCommandResponse(context, id, {
        ...input,
        mainAdd,
        params: bodyParams,
        signal: signal && input.signal ? AbortSignal.any([signal, input.signal]) : (signal ?? input.signal),
      }),
    );
  const operations = context.operations;
  if (operations && hasGateCheck && commandId === plannerGateLaunchCheck)
    return readAndSettleGateLaunch(operations, context.projectId, params?.ticket, send, (value) => value);
  const create = context.createCommandIds?.has(commandId);
  const foreground = input.foreground || input.slot?.kind === "menu";
  if (operations && command?.mutating && !resolveWorkbenchResourceMutation(command) && !create && foreground)
    return runWorkbenchCommandOperation({
      operations,
      projectId: context.projectId,
      command,
      source: input.resource,
      params,
      onAdmitted: input.onAdmitted,
      check: trackGate
        ? checkExactGateLaunch(
            params,
            (args, signal) =>
              Promise.resolve(
                context.executeCommand(
                  plannerGateLaunchCheck,
                  { projectId: context.projectId, params: args, source: "dashboard" },
                  signal,
                ),
              ),
            unwrapCommandValue,
          )
        : undefined,
      write: send,
    });
  const persist =
    operations && command && create
      ? () => runCreateOperation(operations, context.projectId, command, resolved, send, input.createFeedback)
      : send;
  return command ? runResourceMutation(context, command, params, input, persist) : persist();
};
