import { isDeepStrictEqual } from "node:util";
import type { CommandInvocation, CommandMiddlewareResult, JsonObject } from "@pstdio/sdk/extensions";
import type { HostCommandContext as CommandContext } from "pst-api-contracts/extension-host";
import type { CommandFailureDetails } from "pst-api-contracts/extension-kernel";
import type { RuntimeCommandRecord, RuntimeMiddlewareRecord } from "../../types/runtime";
import { ExtensionDefinitionMismatchError } from "../backend-process/protocol";
import { asExtension, runAuthorizedInvocation } from "./invocation-admission";

import type { CommandRunnerHostDeps, HostCommandRunnerEnvironment } from "./types";

export type MiddlewareChainResult =
  | { status: "continue"; invocation: CommandInvocation }
  | { status: "reject"; rejection: CommandFailureDetails };

type BuildMiddlewareContext = (
  invocation: CommandInvocation,
  middleware: RuntimeMiddlewareRecord,
) => Promise<CommandContext> | CommandContext;
type MiddlewareHost = Pick<
  CommandRunnerHostDeps,
  "authorizeInvocation" | "onExtensionReloadRequired" | "onCommandFailure"
>;

export const changedInvocationRejection = (record: RuntimeCommandRecord, env: HostCommandRunnerEnvironment) => {
  if (record.requiresOwnerConfirmation) {
    return { code: "owner_confirmation_changed", reason: "The confirmed command inputs changed before execution." };
  }
  if (env.protectInputs)
    return { code: "access_check_changed", reason: "The resource access check changed before execution." };
  if (env.invocationAuthority?.subject) {
    return { code: "verified_task_invocation_changed", reason: "The verified task inputs changed before execution." };
  }
};

const applyMiddleware = (invocation: CommandInvocation, result: CommandMiddlewareResult): CommandInvocation => {
  if (!result) return invocation;
  if (result.type === "patchParams")
    return { ...invocation, params: { ...invocation.params, ...(result.params as JsonObject) } };
  if (result.type === "replaceParams") return { ...invocation, params: result.params as JsonObject };
  if (result.type === "replaceInvocation") return result.invocation as CommandInvocation;
  return invocation;
};

export const runMiddlewareChain = async (
  middlewares: RuntimeMiddlewareRecord[],
  initialInvocation: CommandInvocation,
  buildCtx: BuildMiddlewareContext,
  host: MiddlewareHost,
  changedInvocation?: CommandFailureDetails,
): Promise<MiddlewareChainResult> => {
  const confirmed = changedInvocation ? structuredClone(initialInvocation) : undefined;
  let invocation = initialInvocation;

  for (const mw of middlewares) {
    const ctx = await buildCtx(invocation, mw);
    let result: CommandMiddlewareResult;
    try {
      const params = invocation.params;
      result = (await runAuthorizedInvocation(host.authorizeInvocation, mw.extensionId, () => {
        ctx.signal?.throwIfAborted();
        return asExtension(mw.extensionId, mw.id, ctx.projectId, () => mw.handler(ctx, params));
      })) as CommandMiddlewareResult;
    } catch (err) {
      if (!ctx.signal?.aborted) host.onCommandFailure?.(mw.extensionId, mw.commandId, err);
      if (err instanceof ExtensionDefinitionMismatchError)
        host.onExtensionReloadRequired?.(err.extensionId, err.message);
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: "reject",
        rejection: { code: "middleware_failed", reason: `Middleware "${mw.id}" threw: ${message}` },
      };
    }

    if (result && result.type === "reject") {
      const { type: _type, ...rejection } = result;
      return {
        status: "reject",
        rejection,
      };
    }

    invocation = applyMiddleware(invocation, result);
    if (changedInvocation && !isDeepStrictEqual(confirmed, invocation)) {
      return { status: "reject", rejection: changedInvocation };
    }
  }

  return { status: "continue", invocation };
};
