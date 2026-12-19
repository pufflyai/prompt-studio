import type { CommandOutcome, EventDeliveryResult, Struct } from "@pstdio/sdk/extensions";
import type { HostEventContext } from "pstdio-api-contracts/extension-host";
import type { ExtensionRuntime } from "../../types/runtime";
import { createContextFactory, createExecuteBuilder, type RunnerState } from "./context";
import { createEventDispatcher } from "./dispatch";
import { executeExtensionCommand } from "./execute-command";
import { executeHostCommand } from "./execute-host-command";
import { consoleLogger, defaultGenerateId } from "./internals";
import { createNavigationScope } from "./navigation-scope";
import type { InvocationScope } from "./scope";
import type {
  BuildEnvironmentInput,
  CommandExecuteInput,
  CommandRunner,
  CommandRunnerHostDeps,
  ExtensionEventDispatchInput,
  InternalExecuteInput,
} from "./types";
import { DEFAULT_MAX_COMMAND_DEPTH } from "./types";
export const createCommandRunner = (runtime: ExtensionRuntime, deps: CommandRunnerHostDeps): CommandRunner => {
  const maxDepth = deps.maxDepth ?? DEFAULT_MAX_COMMAND_DEPTH;
  const generateId = deps.generateId ?? defaultGenerateId;
  const logger = deps.logger ?? consoleLogger;

  const runRef = { run: undefined as unknown as (input: InternalExecuteInput) => Promise<CommandOutcome> };
  const executeBuilder = createExecuteBuilder(runRef);

  const buildEventContext = async (
    ids: BuildEnvironmentInput,
    eventId: string,
    deliveryId: string,
    scope: InvocationScope,
  ) => {
    const env = await deps.buildEnvironment(ids);
    const base = factory.buildExtensionContext(env, ids, 0, scope);
    return { ...base, eventId, deliveryId } satisfies HostEventContext;
  };

  const dispatcher = createEventDispatcher({ runtime, deps, generateId, logger, buildEventContext });
  const factory = createContextFactory(
    dispatcher,
    (extensionId) => deps.createLogger?.(extensionId) ?? logger,
    executeBuilder,
    runtime,
  );
  const state: RunnerState = { runtime, deps, logger, maxDepth, generateId, dispatcher, factory };
  const executeInternal = async (input: InternalExecuteInput) => {
    const hasUi = input.source === "dashboard" || input.source === "command-panel";
    const navigationScope = input.navigationScope?.fork() ?? (hasUi ? createNavigationScope() : undefined);
    const invoke = (signal?: AbortSignal) => executeExtensionCommand(state, { ...input, signal, navigationScope });
    const outcome = await (deps.guardInvocation ? deps.guardInvocation(input.signal, invoke) : invoke(input.signal));
    navigationScope?.complete(outcome.ok);
    if (!outcome.ok || input.navigationScope) return outcome;
    const navigationRequests = navigationScope?.collect();
    return navigationRequests?.length ? { ...outcome, navigationRequests } : outcome;
  };

  runRef.run = executeInternal;

  return {
    buildExtensionContext: async (input: BuildEnvironmentInput, scope?: InvocationScope) => {
      const env = await deps.buildEnvironment(input);
      return factory.buildExtensionContext(env, input, 0, scope);
    },
    execute: (input: CommandExecuteInput) => executeInternal({ ...input, depth: 0 }),
    executeHostCommand: (input) => executeHostCommand(state, input),
    dispatchEvent: (input: ExtensionEventDispatchInput): Promise<EventDeliveryResult> =>
      dispatcher.dispatch(
        input.eventId,
        { ...(input.payload ?? {}), projectId: input.projectId } as Struct,
        {
          projectId: input.projectId,
          workspaceDir: input.payload?.workspaceDir as string | undefined,
          workspaceId: input.payload?.workspaceId as string | undefined,
        },
        input.refresh,
      ),
  };
};

export { createInvocationScope, type InvocationScope, type ScopeDisposer } from "./scope";
export type {
  BuildEnvironmentInput,
  CommandExecuteInput,
  CommandRunner,
  CommandRunnerEnvironment,
  CommandRunnerHostDeps,
  ExtensionEventDispatchInput,
  HostCommandExecuteInput,
  HostCommandRunnerEnvironment,
  RecordsCommandRunnerEnvironment,
  RecordsScopedHostApis,
  ScopedHostApis,
} from "./types";
export { DEFAULT_MAX_COMMAND_DEPTH } from "./types";
