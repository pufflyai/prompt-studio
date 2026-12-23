import type {
  ExtensionConnectionsApi,
  ExtensionProjectContext,
  ExtensionTerminalApi,
  TerminalSessionRequest,
} from "pst-api-contracts/extension-kernel";
import { workspaceEvents } from "pst-api-contracts/extension-kernel";
import type { InvocationScope, ProcessOwner, ScopedHostApis } from "pst-extensions";
import type { ExtensionsRouteDeps } from "../deps";
import { createProcessApi } from "../extension-process-api";
import { resolveProcessTarget } from "../extension-targets";
import type { ProcessEnvironmentSource } from "../process-environment/permissions";
import type { SessionApiScope } from "./session-access";
import { createSessionsApi } from "./sessions";
import type { CommandEnvironmentRuntimeDeps } from "./types";
import { resolveLocalWorkspaceTarget } from "./workspace-target";
import { createWorkspaceTerminal } from "./workspace-terminal";
import { createWorkspacesApi } from "./workspaces";

const withConnectionSignal = (connections: ExtensionConnectionsApi, signal: AbortSignal): ExtensionConnectionsApi => ({
  oauthStatus: (connectionId) => {
    signal.throwIfAborted();
    return connections.oauthStatus(connectionId);
  },
  callTool: (connectionId, input) =>
    connections.callTool(connectionId, {
      ...input,
      signal: input.signal ? AbortSignal.any([signal, input.signal]) : signal,
    }),
  request: <TBody>(connectionId: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) =>
    connections.request<TBody>(connectionId, {
      ...input,
      signal: input.signal ? AbortSignal.any([signal, input.signal]) : signal,
    }),
  stream: (connectionId, input) =>
    connections.stream(connectionId, {
      ...input,
      signal: input.signal ? AbortSignal.any([signal, input.signal]) : signal,
    }),
});

// Every session an invocation opens is killed when that invocation ends. The app-scoped
// supervisor stays the shutdown backstop for sessions the workbench surface owns.
const withSessionOwnership = (terminal: ExtensionTerminalApi, scope: InvocationScope): ExtensionTerminalApi => ({
  openSession: (request: TerminalSessionRequest) => {
    const session = terminal.openSession(request);
    scope.register(() => session.kill());
    return session;
  },
});

export const createScopedHostApis = (
  deps: ExtensionsRouteDeps,
  input: {
    startedBy?: SessionApiScope["startedBy"];
    project: ExtensionProjectContext;
    extensionId: string;
    projectId: string;
    workspaceId?: string;
    eventId?: string;
    workbenchOrigin?: import("pst-api-contracts").WorkbenchOrigin;
    /** The installed source generation this invocation runs. Host environment grants are checked against it. */
    source: ProcessEnvironmentSource;
    extensionOwner: () => ProcessOwner;
  },
  hosts: { connections: ExtensionConnectionsApi; terminal?: ExtensionTerminalApi },
  runtimeDeps: CommandEnvironmentRuntimeDeps,
  scope?: InvocationScope,
): Pick<ScopedHostApis, "sessions" | "workspaces" | "connections" | "process" | "terminal"> => {
  const signal = scope?.signal;
  const resolveCwd = async () => {
    if (signal?.aborted) throw signal.reason;
    const location = await resolveLocalWorkspaceTarget(
      deps,
      {
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        provisioningWorkspaceId: input.eventId === workspaceEvents.provision.id ? input.workspaceId : undefined,
        eventId: input.eventId,
      },
      "process",
    );
    if (signal?.aborted) throw signal.reason;
    return location.root;
  };
  const target = {
    projectId: input.projectId,
    provisioningWorkspaceId: input.eventId === workspaceEvents.provision.id ? input.workspaceId : undefined,
    eventId: input.eventId,
  };
  // Cancellation belongs to the spawn: a child with extension lifetime outlives its invocation.
  const resolveTarget = (workspaceId: string | undefined, spawnSignal: AbortSignal) =>
    resolveProcessTarget(deps, { ...target, workspaceId: workspaceId ?? input.workspaceId }, spawnSignal);
  const terminal = hosts.terminal && resolveCwd ? createWorkspaceTerminal(hosts.terminal, resolveCwd) : hosts.terminal;

  return {
    sessions: createSessionsApi(deps, {
      startedBy: input.startedBy,
      extensionId: input.extensionId,
      projectId: input.projectId,
      project: input.project,
      signal,
      scope,
      workbenchOrigin: input.workbenchOrigin,
    }),
    workspaces: createWorkspacesApi(deps, { projectId: input.projectId, signal, scope }, runtimeDeps),
    connections: signal ? withConnectionSignal(hosts.connections, signal) : hosts.connections,
    process: createProcessApi({
      scope,
      resolveCwd,
      resolveTarget,
      extensionOwner: input.extensionOwner,
      extensionId: input.extensionId,
      hostEnvironment: (names) => deps.extensionProcessEnvironment.authorize(input.projectId, input.source, names),
    }),
    terminal: scope && terminal ? withSessionOwnership(terminal, scope) : terminal,
  };
};
