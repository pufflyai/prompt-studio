import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { CommandOutcomeError, type ResourceRef } from "@pstdio/sdk/extensions";
import { UnresolvedSubmissionError } from "@pstdio/ui";
import { declaredCreateCommandIds } from "pstdio-extensions/workbench";
import type { WorkbenchCore } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { unwrapCommandValue } from "../host/command-response";
import { checkExactGateLaunch, readAndSettleGateLaunch } from "../host/planner-gate-launch-check";
import {
  plannerGateLaunch,
  plannerGateLaunchCheck,
  runWorkbenchCommandOperation,
} from "../host/workbench-command-operation";
import { runCreateOperation } from "../host/workbench-create-operation";
import { resolveWorkbenchResourceMutation } from "../host/workbench-resource-mutation";
import { runWorkspaceWebviewMutation, type WebviewOperationRequest } from "./workspace-webview-mutations";

export type WebviewCommandMetadata = Pick<WorkbenchExtensionMetadata, "commands"> &
  Partial<Pick<WorkbenchExtensionMetadata, "views" | "keybindings">>;

const isWorkspaceMutation = (commandId: string) =>
  ["create", "rename", "delete"].some((action) => commandId === `pstdio.workspaces.command.${action}`);

export const isWorkbenchWebviewReadCommand = (commandId: string, metadata?: WebviewCommandMetadata) => {
  if (!commandId.includes(".command.") || !metadata || isWorkspaceMutation(commandId)) return false;
  const command = metadata.commands.find((record) => record.id === commandId);
  return Boolean(
    command?.readOnly === true &&
      !command.mutating &&
      !command.confirmation &&
      !command.copyResultToClipboard &&
      !resolveWorkbenchResourceMutation(command) &&
      !declaredCreateCommandIds(metadata).has(commandId),
  );
};

export const runWorkbenchWebviewCommandOperation = async (input: {
  workbench: WorkbenchCore;
  projectId: string;
  resource?: ResourceRef;
  request: WebviewOperationRequest;
  metadata?: WebviewCommandMetadata;
  signal?: AbortSignal;
  execute(signal?: AbortSignal): Promise<unknown>;
  readGateLaunch?(params: { ticket: string; attemptId: string }, signal: AbortSignal): Promise<unknown>;
}) => {
  const { request, metadata, projectId, workbench } = input;
  let response: unknown;
  const execute = async (signal?: AbortSignal) => {
    response = await input.execute(signal);
    return response;
  };
  try {
    if (isWorkspaceMutation(request.commandId)) return await runWorkspaceWebviewMutation({ ...input, execute });
    const command = metadata?.commands.find((record) => record.id === request.commandId);
    if (!command || !metadata) return await execute(input.signal);
    if (!declaredCreateCommandIds(metadata).has(command.id)) {
      const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
      if (command.id === plannerGateLaunchCheck && command.extensionId === "pstdio.planner")
        return await readAndSettleGateLaunch(
          operations,
          projectId,
          request.params?.ticket,
          () => execute(input.signal),
          unwrapCommandValue,
        );
      if (!command.mutating) return await execute(input.signal);
      input.signal?.throwIfAborted();
      const declaresGateCheck =
        command.id === plannerGateLaunch &&
        command.extensionId === "pstdio.planner" &&
        metadata.commands.some(
          (record) => record.id === plannerGateLaunchCheck && record.extensionId === "pstdio.planner",
        );
      const check =
        declaresGateCheck && input.readGateLaunch
          ? checkExactGateLaunch(request.params, input.readGateLaunch, unwrapCommandValue)
          : undefined;
      return await runWorkbenchCommandOperation({
        operations,
        projectId,
        command,
        source: input.resource,
        params: request.params,
        check,
        async write(signal) {
          const result = await execute(signal);
          unwrapCommandValue(result);
          return result;
        },
      });
    }
    return await runCreateOperation(
      getWorkbenchOperations(getWorkbenchQueries(workbench)),
      projectId,
      command,
      request.params,
      async (operationSignal) => {
        const signal = input.signal ? AbortSignal.any([operationSignal, input.signal]) : operationSignal;
        signal.throwIfAborted();
        const result = await execute(signal);
        unwrapCommandValue(result);
        return result;
      },
    );
  } catch (error) {
    if (error instanceof UnresolvedSubmissionError)
      return {
        outcome: { ok: false, status: "error", code: "resource_create_unconfirmed", reason: error.message },
      };
    if (error instanceof CommandOutcomeError && response !== undefined) return response;
    throw error;
  }
};
