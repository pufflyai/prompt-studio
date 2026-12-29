import type {
  CommandContext,
  CommandHelpersApi,
  CommandInvocation,
  CommandOutcome,
  CommandSource,
  ExtensionAccountApi,
  ExtensionConnectionsApi,
  ExtensionContextBase,
  ExtensionEventsApi,
  ExtensionLoggerApi,
  ExtensionViewsApi,
  JsonObject,
  NavigationTarget,
  Struct,
} from "@pstdio/sdk/extensions";
import { contractRefId } from "@pstdio/sdk/extensions";
import { qualifyNavigationTarget, queryChangeEnvelopeSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { ExtensionRuntime } from "../../types/runtime";
import { canonicalNavigationOwners } from "../canonical-navigation-owners";
import { boundedQueryAutomation, boundedQueryStorage, rejectUnboundedCollectionRead } from "./collection-query";
import { createCommandRejection } from "./command-rejection";
import { type EventDispatcher, refId } from "./dispatch";
import { anonymousInvocation } from "./environment";
import { markHostContext, markNavigationScoped } from "./host-context";
import type { NavigationScope } from "./navigation-scope";
import type { InvocationScope } from "./scope";
import type {
  BuildEnvironmentInput,
  CommandRunnerEnvironment,
  CommandRunnerHostDeps,
  InternalExecuteInput,
  ScopedHostApis,
} from "./types";

export interface ContextFactory {
  buildExtensionContext(
    env: CommandRunnerEnvironment,
    ids: BuildEnvironmentInput,
    depth: number,
    scope?: InvocationScope,
    navigationScope?: NavigationScope,
    authority?: CommandRunnerEnvironment["invocationAuthority"],
  ): ExtensionContextBase;
  buildCommandContext(
    env: CommandRunnerEnvironment,
    owner: { extensionId: string; name: string },
    commandId: string,
    invocation: CommandInvocation,
    invocationId: string,
    projectId: string,
    source: CommandSource | undefined,
    depth: number,
    scope: InvocationScope,
    workspace?: { workspaceDir?: string; workspaceId?: string },
    navigationScope?: NavigationScope,
  ): CommandContext;
}

export interface RunnerState {
  runtime: ExtensionRuntime;
  deps: CommandRunnerHostDeps;
  logger: ExtensionLoggerApi;
  maxDepth: number;
  generateId: () => string;
  dispatcher: EventDispatcher;
  factory: ContextFactory;
}

/** Where a nested `ctx.commands.execute()` runs from. */
interface NestedExecuteOrigin {
  collectionQuery?: InvocationScope["collectionQuery"];
  navigationScope?: NavigationScope;
  depth: number;
  hasInvocationSubject: boolean;
  extensionId: string;
  projectId: string;
  workspaceDir?: string;
  workspaceId?: string;
  signal?: AbortSignal;
}

const unavailableConnections: ExtensionConnectionsApi = {
  oauthStatus: async () => {
    throw new Error("Extension connections are not available.");
  },
  callTool: async () => {
    throw new Error("Extension connections are not available.");
  },
  request: async () => {
    throw new Error("Extension connections are not available in this host.");
  },
  stream: async function* () {
    yield await Promise.reject(new Error("Extension connections are not available in this host."));
  },
};

const unavailableAccountCall = (): never => {
  throw new Error("The Cloud account is not available in this host.");
};
const unavailableAccount: ExtensionAccountApi = {
  status: unavailableAccountCall,
  deployment: unavailableAccountCall,
  selectDeployment: unavailableAccountCall,
  workspaceSession: unavailableAccountCall,
  workspaceRequest: unavailableAccountCall,

  createTeam: unavailableAccountCall,
  readTeamMembership: unavailableAccountCall,
  writeTeamMembership: unavailableAccountCall,
  login: unavailableAccountCall,
  loginStatus: unavailableAccountCall,
  cancelLogin: unavailableAccountCall,
  logout: unavailableAccountCall,
  devices: unavailableAccountCall,
  renameDevice: unavailableAccountCall,
  removeDevice: unavailableAccountCall,
  projectSyncStatus: unavailableAccountCall,
  retryProjectSyncSource: unavailableAccountCall,
  syncProject: unavailableAccountCall,
  moveProject: unavailableAccountCall,
  stopProjectSync: unavailableAccountCall,
  resolveReturnedChanges: unavailableAccountCall,
};

const unavailableViews = (): never => {
  throw new Error("Saved views are not available in this host.");
};
const unavailableViewsApi: ExtensionViewsApi = {
  list: unavailableViews,
  create: unavailableViews,
  update: unavailableViews,
  remove: unavailableViews,
  reorder: unavailableViews,
  setDefault: unavailableViews,
};

const buildEventsApi = (
  dispatcher: EventDispatcher,
  origin: BuildEnvironmentInput,
  runtime: ExtensionRuntime,
): ExtensionEventsApi => ({
  emit: async (event, payload, options) =>
    dispatcher.dispatch(
      refId(
        typeof event !== "string" &&
          runtime.extensions.some(
            (provider) => provider.id === canonicalExtensionId(event.extensionId ?? origin.extensionId),
          )
          ? { ...event, extensionId: canonicalExtensionId(event.extensionId ?? origin.extensionId) }
          : event,
        origin.extensionId,
      ),
      payload as Struct,
      origin,
      options?.refresh ? queryChangeEnvelopeSchema.parse(options.refresh) : undefined,
    ),
});

// Reads the same project snapshot that `execute` runs against, so only enabled extensions appear.
const discoverImplementations =
  (runtime: ExtensionRuntime): CommandHelpersApi["discover"] =>
  async (contract) => {
    const contractId = contractRefId(contract);
    const names = new Map(runtime.extensions.map((extension) => [extension.id, extension.displayName]));
    return runtime.commands
      .filter((command) => command.implements?.includes(contractId))
      .sort((a, b) => a.extensionId.localeCompare(b.extensionId) || a.localId.localeCompare(b.localId))
      .map((command) => ({
        command: { extensionId: command.extensionId, kind: "command" as const, id: command.localId },
        extensionId: command.extensionId,
        extensionName: names.get(command.extensionId) ?? command.name,
        title: command.title,
        ...(command.description === undefined ? {} : { description: command.description }),
      }));
  };

const buildCommandsApi = (
  createExecute: (origin: NestedExecuteOrigin) => CommandHelpersApi["execute"],
  origin: NestedExecuteOrigin,
  runtime: ExtensionRuntime,
): CommandHelpersApi => ({
  execute: createExecute(origin),
  discover: discoverImplementations(runtime),
  continue: () => ({ type: "continue" }),
  patchParams: (params) => ({ type: "patchParams", params }),
  replaceParams: (params) => ({ type: "replaceParams", params }),
  replaceInvocation: (invocation) => ({ type: "replaceInvocation", invocation }),
  reject: createCommandRejection,
});

export const createExecuteBuilder = (runRef: {
  run: (input: InternalExecuteInput) => Promise<CommandOutcome>;
}): ((origin: NestedExecuteOrigin) => CommandHelpersApi["execute"]) => {
  return (origin) => async (command, invocation) => {
    const id = refId(command, origin.extensionId);
    const outcome = await runRef.run({
      collectionQuery: origin.collectionQuery,
      commandId: id,
      projectId: origin.projectId,
      params: (invocation?.params ?? {}) as JsonObject,
      resource: invocation?.resource,
      slot: invocation?.slot,
      attachment: invocation?.attachment,
      workspaceDir: origin.workspaceDir,
      workspaceId: origin.workspaceId,
      source: "api",
      metadata: invocation?.metadata,
      signal: origin.signal,
      navigationScope: origin.navigationScope,
      depth: origin.depth + 1,
      withoutInvocationSubject: !origin.hasInvocationSubject,
    });
    return outcome as CommandOutcome<never>;
  };
};

export const createContextFactory = (
  dispatcher: EventDispatcher,
  createLogger: (extensionId: string) => ExtensionLoggerApi,
  createExecute: (origin: NestedExecuteOrigin) => CommandHelpersApi["execute"],
  runtime: ExtensionRuntime,
): ContextFactory => ({
  buildExtensionContext(
    env,
    ids,
    depth,
    scope,
    navigationScope,
    authority = anonymousInvocation(env.invocationAuthority),
  ) {
    const hostApis: ScopedHostApis = scope ? env.withScope(scope, authority) : env;
    const origin = {
      collectionQuery: scope?.collectionQuery,
      navigationScope,
      depth,
      hasInvocationSubject: Boolean(authority?.subject && authority.subject.kind !== "human"),
      extensionId: ids.extensionId,
      projectId: ids.projectId,
      workspaceDir: ids.workspaceDir,
      workspaceId: ids.workspaceId,
      signal: scope?.signal,
    };

    return markHostContext({
      projectId: ids.projectId,
      workspaceId: env.workspaceId,
      project: env.project,
      extensionId: ids.extensionId,
      name: ids.name,
      storage: scope?.collectionQuery ? boundedQueryStorage(hostApis.storage) : hostApis.storage,
      resources: hostApis.resources,
      views: env.views ?? unavailableViewsApi,
      navigation: navigationScope
        ? markNavigationScoped({
            open: (target: NavigationTarget) =>
              navigationScope.open(
                canonicalNavigationOwners(qualifyNavigationTarget(target, ids.extensionId, ids.projectId)),
              ),
          })
        : { open: () => {} },
      artifacts: hostApis.artifacts,
      projectFiles: hostApis.projectFiles,
      workspaceFiles: hostApis.workspaceFiles,
      packageFiles: hostApis.packageFiles,
      extensionFiles: hostApis.extensionFiles,
      files: hostApis.files,
      skills: hostApis.skills,
      extensions: hostApis.extensions,
      sessions: hostApis.sessions,
      workspaces: scope?.collectionQuery
        ? { ...hostApis.workspaces, list: rejectUnboundedCollectionRead }
        : hostApis.workspaces,
      commands: buildCommandsApi(createExecute, origin, runtime),
      events: buildEventsApi(dispatcher, ids, runtime),
      notifications: env.notifications ?? {
        desktop: async () => {
          throw new Error("Desktop notifications unavailable");
        },
      },
      activity: env.activity,
      notify: env.notify,
      automation: scope?.collectionQuery ? boundedQueryAutomation(env.automation) : env.automation,
      process: hostApis.process,
      net: env.net,
      connections: hostApis.connections ?? unavailableConnections,
      terminal: hostApis.terminal,
      logger: createLogger(ids.extensionId),
      settings: hostApis.settings,
      account: hostApis.account ?? unavailableAccount,
      diagnostics: hostApis.diagnostics,
    });
  },

  buildCommandContext(
    env,
    owner,
    commandId,
    invocation,
    invocationId,
    projectId,
    source,
    depth,
    scope,
    workspace,
    navigationScope,
  ) {
    const admitted = env.invocationAuthority;
    const authority = depth > 0 && admitted?.subject?.kind === "human" ? { ...admitted, subject: null } : admitted;
    const base = this.buildExtensionContext(
      env,
      {
        projectId,
        extensionId: owner.extensionId,
        name: owner.name,
        workspaceDir: workspace?.workspaceDir,
        workspaceId: workspace?.workspaceId,
      },
      depth,
      scope,
      navigationScope,
      authority,
    );
    return {
      ...base,
      activity: env.activityForInvocation?.(source) ?? base.activity,
      stream: { write: async () => {} },
      commandId,
      invocationId,
      signal: scope.signal,
      invocation: {
        authority,
        source,
        attachment: invocation.attachment,
        slot: invocation.slot,
        metadata: invocation.metadata,
      },
      resource: invocation.resource,
      attachment: invocation.attachment,
      slot: invocation.slot,
      source,
    };
  },
});
