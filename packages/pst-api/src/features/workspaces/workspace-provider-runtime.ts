import type {
  ExtensionContextBase,
  ParamObjectSchema,
  WorkspaceTypeProvider,
} from "pstdio-api-contracts/extension-kernel";
import { withRuntimeOperationOrigin } from "pstdio-diagnostics";
import {
  createCommandRunner,
  createInvocationScope,
  type ExtensionRuntime,
  type InvocationScope,
  normalizeParamOptions,
} from "pstdio-extensions";
import { apiLogger } from "../../lib/logger";
import { createCommandEnvironment } from "../extensions/command-environment";
import { logCommandFailure } from "../extensions/extension-logger";
import {
  ExtensionRuntimeGenerationStaleError,
  resolveEnabledSourceForRecord,
} from "../extensions/project-extension-runtime-snapshot";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithSelectedRuntimeSnapshot,
} from "../extensions/project-runtime-execution";
import type { WorkspacesRouteDeps } from "./deps";
import { createWorkspaceProviderDirectory } from "./workspace-provider-directory";
import { legacyGitProviderId, runtimeProviderId, worktreeProviderId } from "./workspace-provider-identity";
import { createWorkspaceProviderProcess } from "./workspace-provider-process";

export interface WorkspaceProviderHandle {
  context: ExtensionContextBase;
  provider: WorkspaceTypeProvider;
  contextForScope?(scope: InvocationScope, processEnvironment?: Record<string, string>): Promise<ExtensionContextBase>;
  /** Runs on the provider's runtime generation and passes the signal that retires it. */
  runWithSnapshot?<T>(invoke: (signal?: AbortSignal) => Promise<T>): Promise<T>;
  normalizeParams?(schema: ParamObjectSchema): ParamObjectSchema;
}

export interface WorkspaceProviderRuntime {
  find(
    deps: WorkspacesRouteDeps,
    input: { projectId: string; providerId: string; workspaceId?: string; workspaceDir?: string },
  ): Promise<WorkspaceProviderHandle | undefined>;
}

// Provider callbacks are extension code, so their database work is scheduled as that extension's.
const attributeProvider = (
  provider: WorkspaceTypeProvider,
  origin: { projectId: string; extensionId: string },
  authorize: ReturnType<typeof authorizeRuntimeInvocation>,
) =>
  Object.fromEntries(
    Object.entries(provider).map(([key, value]) => [
      key,
      typeof value === "function"
        ? (...args: unknown[]) =>
            withRuntimeOperationOrigin({ kind: "command", name: `workspace-provider.${key}`, ...origin }, () =>
              authorize(origin.extensionId, () => value.apply(provider, args)),
            )
        : value,
    ]),
  ) as WorkspaceTypeProvider;

export const providerLogger = {
  info: (message: string, metadata?: Record<string, unknown>) =>
    apiLogger.info({ event: "workspace.provider.log", metadata: metadata ?? {} }, message),
  warn: (message: string, metadata?: Record<string, unknown>) =>
    apiLogger.warn({ event: "workspace.provider.log", metadata: metadata ?? {} }, message),
  error: (message: string, metadata?: Record<string, unknown>) =>
    apiLogger.error({ event: "workspace.provider.log", metadata: metadata ?? {} }, message),
};

export const findWorkspaceProviderRecord = (runtime: Pick<ExtensionRuntime, "workspaceTypes">, providerId: string) =>
  runtime.workspaceTypes.find((candidate) => candidate.id === runtimeProviderId(providerId)) ??
  ([worktreeProviderId, legacyGitProviderId].includes(providerId)
    ? runtime.workspaceTypes.find((candidate) => candidate.id === legacyGitProviderId)
    : undefined);

export const defaultWorkspaceProviderRuntime: WorkspaceProviderRuntime = {
  async find(deps, input) {
    const snapshot = await deps.extensionRuntimeCatalog.get(input.projectId);
    const record = findWorkspaceProviderRecord(snapshot.runtime, input.providerId);
    if (!record) return undefined;
    const installedSource = resolveEnabledSourceForRecord(
      record.sourcePath,
      snapshot.enabledSources,
      snapshot.runtime.extensions,
    )?.installedSource;

    const runner = createCommandRunner(snapshot.runtime, {
      onCommandFailure: logCommandFailure,
      guardInvocation: runtimeInvocationGuard(snapshot),
      authorizeInvocation: authorizeRuntimeInvocation(snapshot),
      logger: providerLogger,
      buildEnvironment: (environmentInput) =>
        createCommandEnvironment(deps, snapshot.enabledSources, {
          artifactMounts: snapshot.runtime.artifactMounts,
          extensionId: environmentInput.extensionId,
          name: environmentInput.name,
          project: snapshot.project,
          projectId: environmentInput.projectId,
          settings: snapshot.runtime.settings,
          workspaceDir: environmentInput.workspaceDir,
          workspaceId: environmentInput.workspaceId,
        }),
    });
    const buildContext = async (scope?: InvocationScope, processEnvironment?: Record<string, string>) => {
      // Register directory ownership first so it releases after child-process cleanup.
      const directory = input.workspaceId
        ? createWorkspaceProviderDirectory(
            deps,
            {
              projectId: input.projectId,
              providerId: input.providerId,
              workspaceId: input.workspaceId,
            },
            scope,
          )
        : undefined;
      const context = await runner.buildExtensionContext(
        {
          projectId: input.projectId,
          extensionId: record.extensionId,
          name: record.name,
          workspaceDir: input.workspaceDir,
          workspaceId: input.workspaceId,
        },
        scope,
      );
      // Only the direct lifecycle callback can prepare an unavailable target.
      // Commands and hooks keep the runner's ordinary readiness checks.
      context.process = createWorkspaceProviderProcess(
        deps,
        { ...input, extensionId: record.extensionId, installedSource, processEnvironment },
        scope,
      );
      if (directory) context.localDirectory = directory;
      return context;
    };
    return {
      context: await buildContext(),
      contextForScope: buildContext,
      runWithSnapshot: (invoke) =>
        runWithSelectedRuntimeSnapshot(snapshot, invoke, undefined, { extensionId: record.extensionId }),
      provider: attributeProvider(
        record.provider,
        { projectId: input.projectId, extensionId: record.extensionId },
        authorizeRuntimeInvocation(snapshot),
      ),
      normalizeParams: (schema) => {
        const diagnostics: ExtensionRuntime["diagnostics"] = [];
        const params = normalizeParamOptions(schema, record, {
          commandIds: new Set(snapshot.runtime.commands.map((command) => command.id)),
          diagnostics,
        });
        if (diagnostics.length) throw new Error(diagnostics.map((item) => item.message).join("\n"));
        return params ?? {};
      },
    };
  },
};

export const findWorkspaceProvider = (
  deps: WorkspacesRouteDeps,
  input: Parameters<WorkspaceProviderRuntime["find"]>[1],
) => (deps.workspaceProviderRuntime ?? defaultWorkspaceProviderRuntime).find(deps, input);

const PROVIDER_OPERATION_TIMEOUT_MS = 30_000;

export const runWorkspaceProviderCall = async <T>(
  call: (signal: AbortSignal) => Promise<T> | T,
  options: { signal?: AbortSignal; timeoutMs?: number | null } = {},
) => {
  if (options.signal?.aborted) throw new Error("Workspace provider operation aborted.");

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs === undefined ? PROVIDER_OPERATION_TIMEOUT_MS : options.timeoutMs;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let removeAbortListener = () => {};
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    if (timeoutMs === null) return;
    timeout = setTimeout(() => {
      const error = new Error(`Workspace provider operation timed out after ${timeoutMs}ms.`);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  const abortPromise = new Promise<never>((_resolve, reject) => {
    const signal = options.signal;
    if (!signal) return;
    const onAbort = () => {
      const error = new Error("Workspace provider operation aborted.");
      controller.abort(error);
      reject(error);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    removeAbortListener = () => signal.removeEventListener("abort", onAbort);
  });

  try {
    return await Promise.race([Promise.resolve().then(() => call(controller.signal)), timeoutPromise, abortPromise]);
  } finally {
    if (timeout) clearTimeout(timeout);
    removeAbortListener();
  }
};

export const runWorkspaceProviderOperation = async <T>(
  handle: WorkspaceProviderHandle,
  call: (context: ExtensionContextBase, signal: AbortSignal) => Promise<T> | T,
  options: {
    signal?: AbortSignal;
    /** Use null for verified Git cleanup, which must finish once Git starts changing backing. */
    timeoutMs?: number | null;
    processEnvironment?: Record<string, string>;
    /** Cancel resources while still accepting a late create reference for cleanup. */
    resourceSignal?: AbortSignal;
  } = {},
) => {
  const invoke = async (generationSignal?: AbortSignal) => {
    let scope: InvocationScope | undefined;
    try {
      return await runWorkspaceProviderCall(async (signal) => {
        const parents = [signal, options.resourceSignal, generationSignal].filter((value) => value !== undefined);
        scope = createInvocationScope({
          logger: providerLogger,
          parent: parents.length === 1 ? signal : AbortSignal.any(parents),
        });
        const context = handle.contextForScope
          ? await handle.contextForScope(scope, options.processEnvironment)
          : handle.context;
        scope.signal.throwIfAborted();
        return call(context, scope.signal);
      }, options);
    } finally {
      await scope?.close();
    }
  };
  if (!handle.runWithSnapshot) return invoke();
  if (!options.resourceSignal) return handle.runWithSnapshot(invoke);
  // Retirement aborts the provider's scope, but a create that still returns a reference owns
  // external backing: the host keeps that result so it reaches persistence or late-create cleanup.
  let late: Promise<T> | undefined;
  try {
    return await handle.runWithSnapshot((generationSignal) => {
      late = invoke(generationSignal);
      return late;
    });
  } catch (error) {
    if (late && error instanceof ExtensionRuntimeGenerationStaleError) return late;
    throw error;
  }
};
