import type {
  CommandInvocation,
  CommandNotice,
  CommandOutcome,
  CommandSource,
  JsonObject,
} from "@pstdio/sdk/extensions";
import { withRuntimeOperationOrigin } from "pstdio-diagnostics";
import type { RuntimeCommandRecord, RuntimeMiddlewareRecord } from "../../types/runtime";
import { ExtensionDefinitionMismatchError } from "../backend-process/protocol";
import { approvedLaneParams, boardLaneResult, validateExtensionInvocation } from "./board-lane-invocation";
import { validateCollectionQueryRequest, validateCollectionQueryResult } from "./collection-query";
import { readCommandRejection } from "./command-rejection";
import { createCommandStreamWriter } from "./command-stream";
import type { RunnerState } from "./context";
import { type EventDispatcher, lifecycleEventId } from "./dispatch";
import { createEnvironmentCache, environmentFailedOutcome, withNotices, withoutInvocationSubject } from "./environment";
import { findCommand, findPrivateHandler, middlewaresFor, serializeError } from "./internals";
import {
  admitInvocation,
  asExtension,
  holdsAdmission,
  overloadedOutcome,
  ownerConfirmationRejection,
  runAuthorizedInvocation,
  withAdmission,
} from "./invocation-admission";
import { changedInvocationRejection, type MiddlewareChainResult, runMiddlewareChain } from "./middleware";
import { createInvocationScope, type InvocationScope } from "./scope";
import type { HostCommandRunnerEnvironment, InternalExecuteInput } from "./types";

const streamCancelled = (input: InternalExecuteInput, scope: InvocationScope) =>
  Boolean(input.onChunk && scope.signal.aborted);

// The caller went away, such as a closed view releasing its stream or a dropped request. Releasing
// that work is expected, so it is neither logged nor announced as a command failure.
const callerCancelled = (input: InternalExecuteInput) => Boolean(input.signal?.aborted);

const failureLifecycle = (lifecycle: EventDispatcher | undefined, input: InternalExecuteInput) =>
  callerCancelled(input) ? undefined : lifecycle;

const serializeCommandFailure = (state: RunnerState, error: unknown) => {
  if (error instanceof ExtensionDefinitionMismatchError)
    state.deps.onExtensionReloadRequired?.(error.extensionId, error.message);
  return serializeError(error);
};

const buildRequestPayload = (
  record: RuntimeCommandRecord,
  invocation: CommandInvocation,
  invocationId: string,
  projectId: string,
  source: CommandSource | undefined,
) => ({
  commandId: record.id,
  invocationId,
  source,
  params: invocation.params,
  resource: invocation.resource,
  projectId,
});

/**
 * Opens the invocation scope that owns every host resource the command creates, and closes it
 * once the command settles. A nested command runs inside its own scope, which closes first.
 */
export const executeExtensionCommand = async (
  state: RunnerState,
  input: InternalExecuteInput,
): Promise<CommandOutcome> => {
  const owner = findCommand(state.runtime, input.commandId) ?? findPrivateHandler(state.runtime, input.commandId);
  const admitting = owner && !holdsAdmission(owner.extensionId) ? owner : undefined;
  const admission = admitting && admitInvocation(admitting.extensionId);
  if (admitting && !admission) return overloadedOutcome(admitting.extensionId);
  const scope = createInvocationScope({ logger: state.logger, parent: input.signal });
  scope.collectionQuery = input.collectionQuery;
  // A cancelled handler that never settles must not hold the extension's allowance forever.
  if (admission) scope.signal.addEventListener("abort", admission.release, { once: true });
  try {
    const run = () =>
      withRuntimeOperationOrigin({ kind: "command", name: input.commandId, projectId: input.projectId }, () =>
        runExtensionCommand(state, input, scope),
      );
    const outcome = await (admission ? withAdmission(admission, run) : run());
    if (owner && !outcome.ok && outcome.status === "error" && !callerCancelled(input))
      state.deps.onCommandFailure?.(
        owner.extensionId,
        owner.id,
        outcome.error ?? { message: outcome.reason, cause: outcome.cause },
      );
    return outcome;
  } finally {
    await scope.close();
    admission?.release();
  }
};

// Automatic board reads must not trigger lifecycle subscribers that can perform writes.
const commandLifecycle = (state: RunnerState, id: string) =>
  state.runtime.boardLaneCommands?.has(id) ? undefined : state.dispatcher;

const runExtensionCommand = async (
  state: RunnerState,
  input: InternalExecuteInput,
  scope: InvocationScope,
): Promise<CommandOutcome> => {
  input.signal?.throwIfAborted();
  if (input.depth > state.maxDepth) {
    return {
      ok: false,
      status: "rejected",
      code: "nested_depth_exceeded",
      reason: `Nested command depth exceeded (${state.maxDepth}) while invoking ${input.commandId}`,
    };
  }

  const record = findCommand(state.runtime, input.commandId);
  if (!record) {
    const handler = findPrivateHandler(state.runtime, input.commandId);
    if (handler) return executePrivateHandler(state, input, handler, scope);

    return {
      ok: false,
      status: "error",
      code: "command_not_found",
      reason: `Command "${input.commandId}" is not registered`,
    };
  }

  if (input.onChunk && !record.stream)
    return { ok: false, status: "error", code: "command_not_streamable", reason: "Command does not declare a stream." };
  const lifecycle = commandLifecycle(state, record.id);
  const lifecycleOrigin = { ...input, signal: input.onChunk ? scope.signal : undefined };
  const writer = createCommandStreamWriter(input.onChunk, scope.signal);
  scope.register(writer.close);
  const notices: CommandNotice[] = [];
  const envFor = createEnvironmentCache(state.deps, input.projectId, notices, {
    workspaceDir: input.workspaceDir,
    workspaceId: input.workspaceId,
    withoutInvocationSubject: input.withoutInvocationSubject,
  });
  let commandEnv: HostCommandRunnerEnvironment;
  try {
    commandEnv = await envFor(record);
  } catch (err) {
    return environmentFailedOutcome(err);
  }
  const restriction = ownerConfirmationRejection(record, input, commandEnv);
  if (restriction) return restriction;

  const invocationId = state.generateId();
  const initialInvocation: CommandInvocation = {
    params: (input.params ?? {}) as JsonObject,
    resource: input.resource,
    attachment: input.attachment,
    slot: input.slot,
    metadata: input.metadata,
  };

  const buildCommandCtx = (invocation: CommandInvocation) =>
    state.factory.buildCommandContext(
      commandEnv,
      record,
      record.id,
      invocation,
      invocationId,
      input.projectId,
      input.source,
      input.depth,
      scope,
      { workspaceDir: input.workspaceDir, workspaceId: input.workspaceId },
      input.navigationScope,
    );
  const buildMiddlewareCtx = async (invocation: CommandInvocation, middleware: RuntimeMiddlewareRecord) =>
    state.factory.buildCommandContext(
      withoutInvocationSubject(await envFor(middleware)),
      middleware,
      record.id,
      invocation,
      invocationId,
      input.projectId,
      input.source,
      input.depth,
      scope,
      { workspaceDir: input.workspaceDir, workspaceId: input.workspaceId },
      input.navigationScope,
    );

  const requestedPayload = buildRequestPayload(record, initialInvocation, invocationId, input.projectId, input.source);
  await lifecycle?.dispatch(lifecycleEventId("requested", record.id), requestedPayload, lifecycleOrigin);

  let middlewareResult: MiddlewareChainResult;
  try {
    middlewareResult = await runMiddlewareChain(
      middlewaresFor(state.runtime, record.id),
      initialInvocation,
      buildMiddlewareCtx,
      state.deps,
      changedInvocationRejection(record, commandEnv),
    );
  } catch (err) {
    return withNotices(environmentFailedOutcome(err), notices);
  }

  if (middlewareResult.status === "reject") {
    const rejectedPayload = { ...requestedPayload, ...middlewareResult.rejection };
    await lifecycle?.dispatch(lifecycleEventId("rejected", record.id), rejectedPayload, lifecycleOrigin);
    return withNotices(
      {
        ok: false,
        status: "rejected",
        ...middlewareResult.rejection,
      },
      notices,
    );
  }

  const finalInvocation = middlewareResult.invocation;

  const validation = validateExtensionInvocation(state.runtime, record, input.projectId, finalInvocation);
  if (!validation.ok) {
    const rejectedPayload = {
      ...requestedPayload,
      params: finalInvocation.params,
      code: "invalid_params",
      reason: validation.reason,
    };
    await lifecycle?.dispatch(lifecycleEventId("rejected", record.id), rejectedPayload, lifecycleOrigin);
    return withNotices({ ok: false, status: "rejected", code: "invalid_params", reason: validation.reason }, notices);
  }

  const approvedParams = approvedLaneParams(state.runtime, record.id, finalInvocation.params);
  const startedPayload = {
    ...requestedPayload,
    params: finalInvocation.params,
    resource: finalInvocation.resource,
  };

  await lifecycle?.dispatch(lifecycleEventId("started", record.id), startedPayload, lifecycleOrigin);

  const start = Date.now();
  try {
    if (input.signal?.aborted) throw input.signal.reason;
    const ctx = { ...buildCommandCtx(finalInvocation), stream: writer };
    const raw = await runAuthorizedInvocation(state.deps.authorizeInvocation, record.extensionId, () => {
      scope.signal.throwIfAborted();
      return asExtension(record.extensionId, record.id, input.projectId, () => record.run(ctx, finalInvocation.params));
    });
    const value = boardLaneResult(state.runtime, record.id, approvedParams, raw);
    if (streamCancelled(input, scope)) throw scope.signal.reason;
    const elapsedMs = Date.now() - start;
    await lifecycle?.dispatch(
      lifecycleEventId("completed", record.id),
      {
        ...startedPayload,
        result: value,
        elapsedMs,
      },
      lifecycleOrigin,
    );
    return withNotices({ ok: true, status: "success", value }, notices);
  } catch (err) {
    const rejection = readCommandRejection(err, scope.signal);
    if (rejection) {
      await lifecycle?.dispatch(
        lifecycleEventId("rejected", record.id),
        { ...startedPayload, ...rejection },
        lifecycleOrigin,
      );
      return withNotices({ ...rejection, ok: false, status: "rejected" }, notices);
    }
    const elapsedMs = Date.now() - start;
    const error = serializeCommandFailure(state, err);
    await failureLifecycle(lifecycle, input)?.dispatch(
      lifecycleEventId("failed", record.id),
      {
        ...startedPayload,
        reason: error.message,
        error: structuredClone(error),
        elapsedMs,
      },
      lifecycleOrigin,
    );
    return withNotices(
      {
        ok: false,
        status: "error",
        code: streamCancelled(input, scope) ? "command_stream_cancelled" : "handler_threw",
        reason: error.message,
        error,
      },
      notices,
    );
  }
};

const executePrivateHandler = async (
  state: RunnerState,
  input: InternalExecuteInput,
  handler: NonNullable<ReturnType<typeof findPrivateHandler>>,
  scope: InvocationScope,
): Promise<CommandOutcome> => {
  scope.collectionQuery ??= handler.collectionQuery;
  const notices: CommandNotice[] = [];
  const envFor = createEnvironmentCache(state.deps, input.projectId, notices, {
    workspaceDir: input.workspaceDir,
    workspaceId: input.workspaceId,
  });

  let env: HostCommandRunnerEnvironment;
  try {
    env = await envFor(handler);
  } catch (err) {
    return environmentFailedOutcome(err);
  }

  const invocationId = state.generateId();
  const params = (input.params ?? {}) as JsonObject;
  const requestPayload = {
    commandId: handler.id,
    invocationId,
    source: input.source,
    params,
    resource: input.resource,
    projectId: input.projectId,
  };

  await state.dispatcher.dispatch(lifecycleEventId("requested", handler.id), requestPayload, input);
  await state.dispatcher.dispatch(lifecycleEventId("started", handler.id), requestPayload, input);

  const start = Date.now();
  try {
    validateCollectionQueryRequest(handler.collectionQuery, params);
    const ctx = state.factory.buildExtensionContext(
      env,
      {
        projectId: input.projectId,
        extensionId: handler.extensionId,
        name: handler.name,
        workspaceDir: input.workspaceDir,
        workspaceId: input.workspaceId,
      },
      input.depth,
      scope,
      input.navigationScope,
    );
    ctx.activity = env.activityForInvocation?.(input.source) ?? ctx.activity;
    const value = await runAuthorizedInvocation(state.deps.authorizeInvocation, handler.extensionId, () => {
      scope.signal.throwIfAborted();
      return asExtension(handler.extensionId, handler.id, input.projectId, () => handler.handler(ctx, params));
    });
    validateCollectionQueryResult(handler.collectionQuery, params, value);
    const elapsedMs = Date.now() - start;
    await state.dispatcher.dispatch(
      lifecycleEventId("completed", handler.id),
      {
        ...requestPayload,
        result: value,
        elapsedMs,
      },
      input,
    );
    return withNotices({ ok: true, status: "success", value }, notices);
  } catch (err) {
    const elapsedMs = Date.now() - start;
    const error = serializeCommandFailure(state, err);
    await failureLifecycle(state.dispatcher, input)?.dispatch(
      lifecycleEventId("failed", handler.id),
      {
        ...requestPayload,
        reason: error.message,
        error: structuredClone(error),
        elapsedMs,
      },
      input,
    );
    return withNotices({ ok: false, status: "error", code: "handler_threw", reason: error.message, error }, notices);
  }
};
