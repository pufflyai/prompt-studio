import type { CommandExecuteRequest, CommandExecutionResult, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { NavigationTarget, PlacementIdentity } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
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
import { runCommandConfirmation } from "./workbench-command-confirmation";
import { runWorkbenchCommandOperation } from "./workbench-command-operation";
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
  /** A successful creation receipt remains valid after its original viewer closes. */
  onReplacementResult?(resource: ResourceRef): void;
  onViewerReplace?(resource: ResourceRef, value: unknown): void;
  onNavigationCommit?(): void;
  onAdmitted?(): void;
  createFeedback?: CreateOperationFeedback;
  removalVersion?: number;
  isViewerCurrent?(): boolean;
  placement?: PlacementIdentity;
  region?: WorkbenchPanelRegion;
  source?: WorkbenchCommandExecutionContext["source"];
  settingsSubmission?: WorkbenchCommandExecutionContext["settingsSubmission"];
  mainAdd?: MainAddNavigation;
  workspaceId?: string;
  signal?: AbortSignal;
  requireReadOnly?: true;
  metadata?: Record<string, unknown>;
  foreground?: true;
  /** The host already asked for this command's declared confirmation, such as once for several rows. */
  confirmed?: true;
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
  workbench: Partial<Pick<WorkbenchModuleContext, "commands" | "commandPalette">>,
  command: WorkbenchExtensionMetadata["commands"][number],
  body: CommandExecuteRequest,
  { signal, settingsSubmission }: ExecuteWorkbenchExtensionCommandInput,
) => {
  if (
    settingsSubmission &&
    settingsSubmission.extensionId === command.extensionId &&
    settingsSubmission.registration === workbench.commands?.getCommand(command.id) &&
    !signal?.aborted
  )
    return;
  const confirmed = await workbench.commandPalette?.requestConfirmation(text(command.title, command.id), {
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
  ...(input.requireReadOnly && { requireReadOnly: true }),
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

/** A command can finish after someone closed the Side Panel. What it opens there then waits in the closed panel. */
const captureSidePanel = ({
  pages,
  sidePanel,
}: Pick<WorkbenchModuleContext, "pages"> & Partial<Pick<WorkbenchModuleContext, "sidePanel">>) => {
  const location = pages.store.getState().location;
  const closeCount = sidePanel?.getCloseCount();
  return {
    async keepClosed<T>(open: () => Promise<T>) {
      const closed = sidePanel?.getMode() === "closed" && sidePanel.getCloseCount() !== closeCount;
      const opened = await open();
      if (closed && sidePanel.getMode() !== "closed" && pages.store.getState().location === location)
        sidePanel.setMode("closed");
      return opened;
    },
  };
};

const recordReplacement = (input: ExecuteWorkbenchExtensionCommandInput, target: NavigationTarget) => {
  if (
    target.kind === "viewer" &&
    target.operation === "replace" &&
    target.from?.id === input.resource?.id &&
    target.from?.type === input.resource?.type
  )
    input.onReplacementResult?.(target.resource);
};
export const executeWorkbenchExtensionCommandResponse = async (
  context: Pick<WorkbenchExtensionCommandContext, "executeCommand" | "projectId" | "metadata"> & {
    workbench: Pick<WorkbenchModuleContext, "navigation" | "notifications" | "resources" | "viewers" | "pages"> &
      Partial<Pick<WorkbenchModuleContext, "commands" | "commandPalette" | "sidePanel">>;
  },
  commandId: string,
  input: ExecuteWorkbenchExtensionCommandInput = {},
) => {
  const { pages } = context.workbench;
  const addTray = captureMainAddTray(pages, input);
  const declaredCommand = context.metadata?.commands.find((candidate) => candidate.id === commandId);
  const command = declaredCommand ?? context.workbench.commands?.getCommand(commandId)?.command;
  let body = commandBody(context.projectId, input);
  if (input.requireReadOnly) return context.executeCommand(commandId, body, input.signal);
  if (declaredCommand?.requiresOwnerConfirmation) {
    body = structuredClone(body);
    const rejected = await confirmOwnerAction(context.workbench, declaredCommand, body, input);
    if (rejected) return rejected;
    body.ownerConfirmed = true;
  }
  const captured = context.workbench.viewers.captureContext(input.placement);
  const side = captureSidePanel(context.workbench);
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
      recordReplacement(input, target);
      if (input.signal?.aborted || addTray?.isCurrent() === false) break;
      try {
        const navigationTarget = commandViewerTarget(target, captured.viewer, pages);
        const placement = commandPlacement(navigationTarget, input, addTray);
        const [opened] = await side.keepClosed(() =>
          context.workbench.navigation.openTarget(
            toWorkbenchNavigationTarget(navigationTarget, { region: placement.region }),
            {
              ...invocation,
              trayAction: placement.trayAction,
              trayRegion: placement.trayRegion,
              onViewerReplace: (resource) => input.onViewerReplace?.(resource, outcome.value),
              projectId: context.projectId,
            },
          ),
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
  const params = command?.confirmation ? { ...resolved, [command.confirmation.confirmedParam]: true } : resolved;
  const send = async (signal?: AbortSignal, id = commandId, bodyParams = params) =>
    unwrapCommandValue(
      await executeWorkbenchExtensionCommandResponse(context, id, {
        ...input,
        mainAdd,
        params: bodyParams,
        signal: signal && input.signal ? AbortSignal.any([signal, input.signal]) : (signal ?? input.signal),
      }),
    );
  if (input.requireReadOnly) return send();
  const operations = context.operations;
  const create = context.createCommandIds?.has(commandId);
  const foreground = input.foreground || input.slot?.kind === "menu";
  if (operations && command?.mutating && !resolveWorkbenchResourceMutation(command) && !create && foreground) {
    const run = () =>
      runWorkbenchCommandOperation({
        operations,
        projectId: context.projectId,
        command,
        source: input.resource,
        params,
        onAdmitted: input.onAdmitted,
        write: send,
      });
    return command.confirmation && !input.confirmed
      ? runCommandConfirmation(context, command, params, run, { signal: input.signal })
      : run();
  }
  const persist =
    operations && command && create
      ? () => runCreateOperation(operations, context.projectId, command, resolved, send, input.createFeedback)
      : send;
  return command && !input.confirmed ? runResourceMutation(context, command, params, input, persist) : persist();
};
