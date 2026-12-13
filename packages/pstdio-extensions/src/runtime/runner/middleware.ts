import { isDeepStrictEqual } from "node:util";
import type { CommandContext, CommandInvocation, CommandMiddlewareResult, JsonObject } from "@pstdio/sdk/extensions";
import type { CommandFailureDetails } from "pstdio-api-contracts/extension-kernel";
import type { RuntimeMiddlewareRecord } from "../../types/runtime";
import { asExtension, runAuthorizedInvocation } from "./invocation-admission";

import type { ExtensionInvocationAuthorization } from "./types";

export type MiddlewareChainResult =
  | { status: "continue"; invocation: CommandInvocation }
  | { status: "reject"; rejection: CommandFailureDetails };

export const runMiddlewareChain = async (
  middlewares: RuntimeMiddlewareRecord[],
  initialInvocation: CommandInvocation,
  buildCtx: (
    invocation: CommandInvocation,
    middleware: RuntimeMiddlewareRecord,
  ) => Promise<CommandContext> | CommandContext,
  authorize?: ExtensionInvocationAuthorization,
  options?: { preserveInvocation?: boolean },
): Promise<MiddlewareChainResult> => {
  const confirmed = options?.preserveInvocation ? structuredClone(initialInvocation) : undefined;
  let invocation = initialInvocation;

  for (const mw of middlewares) {
    const ctx = await buildCtx(invocation, mw);
    let result: CommandMiddlewareResult;
    try {
      const params = invocation.params;
      result = (await runAuthorizedInvocation(authorize, mw.extensionId, () => {
        ctx.signal?.throwIfAborted();
        return asExtension(mw.extensionId, mw.id, ctx.projectId, () => mw.handler(ctx, params));
      })) as CommandMiddlewareResult;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: "reject",
        rejection: { code: "middleware_failed", reason: `Middleware "${mw.id}" threw: ${message}` },
      };
    }

    if (!result || result.type === "continue") continue;

    if (result.type === "reject") {
      const { type: _type, ...rejection } = result;
      return {
        status: "reject",
        rejection,
      };
    }

    if (result.type === "patchParams") {
      invocation = { ...invocation, params: { ...invocation.params, ...(result.params as JsonObject) } };
      continue;
    }

    if (result.type === "replaceParams") {
      invocation = { ...invocation, params: result.params as JsonObject };
      continue;
    }

    if (result.type === "replaceInvocation") {
      invocation = result.invocation as CommandInvocation;
    }
  }

  if (confirmed && !isDeepStrictEqual(confirmed, invocation)) {
    return {
      status: "reject",
      rejection: {
        code: "owner_confirmation_changed",
        reason: "The confirmed command inputs changed before execution.",
      },
    };
  }
  return { status: "continue", invocation };
};
