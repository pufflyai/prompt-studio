import {
  type CommandExecuteBody,
  type CommandExecuteResponse,
  type CommandOutcome,
  type JsonObject,
  type JsonValue,
  queryChangeEnvelopeSchema,
  resolveCommandResourceParams,
} from "pstdio-api-contracts";
import { canonicalExtensionId, extensionReloadRequiredCode } from "pstdio-api-contracts/extension-host";
import {
  canonicalRuntimeId,
  createCommandRunner,
  createReadBoundary,
  type ExtensionRuntime,
  type RuntimeCommandRecord,
} from "pstdio-extensions";
import { declaredCreateCommandIds } from "pstdio-extensions/workbench";
import { z } from "zod";
import { withStorageObservation } from "../../services/shared-files/storage-observation";
import { submittedWorkbenchOrigin } from "../sessions/workbench-context";
import { createCommandEnvironment } from "./command-environment";
import type { ExtensionsRouteDeps } from "./deps";
import { publishExtensionEventNotifications } from "./extension-event-notifications";
import { createExtensionLogger } from "./extension-logger";
import {
  type ProjectExtensionRuntimeSnapshot,
  resolveEnabledSourceForRecord,
} from "./project-extension-runtime-snapshot";
import { canonicalSourcePath } from "./project-extension-runtime-sources";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "./project-runtime-execution";

export class ExtensionCommandNotFoundError extends Error {
  constructor(readonly commandId: string) {
    super(`Command "${commandId}" is not registered`);
  }
}
export class CommandWorkspaceNotFoundError extends Error {
  constructor(readonly workspaceId: string) {
    super(`Workspace "${workspaceId}" was not found in this project`);
  }
}
export const resolveCommandWorkspaceDir = (workspace: { root_path: string | null; execution_kind: string }) =>
  workspace.execution_kind === "local" ? (workspace.root_path ?? undefined) : undefined;

const mentionsMismatch = (value: JsonValue | undefined, message: string): boolean => {
  if (typeof value === "string") return value.includes(message);
  return (
    value !== undefined &&
    value !== null &&
    typeof value === "object" &&
    Object.values(value).some((item) => mentionsMismatch(item, message))
  );
};

const withReloadRequired = (
  outcome: CommandOutcome,
  mismatches: Map<string, string>,
  { runtime, enabledSources }: ProjectExtensionRuntimeSnapshot,
): CommandOutcome => {
  const diagnostics = outcome.diagnostics?.filter(({ code }) => code !== extensionReloadRequiredCode);
  // Only surface host-observed mismatches that the caller forwards in the failure.
  const reloads = outcome.ok
    ? []
    : [...mismatches].filter(
        ([, message]) =>
          outcome.reason.includes(message) ||
          mentionsMismatch(outcome.cause, message) ||
          mentionsMismatch(outcome.error?.cause, message),
      );
  if (!reloads.length && diagnostics?.length === outcome.diagnostics?.length) return outcome;
  return {
    ...outcome,
    diagnostics: [
      ...(diagnostics ?? []),
      ...reloads.map(([extensionId]) => {
        const record = runtime.extensions.find(({ id }) => canonicalExtensionId(id) === extensionId);
        const candidates = enabledSources.filter(
          ({ installedSource }) => canonicalExtensionId(installedSource.extension_id) === extensionId,
        );
        const source = record && resolveEnabledSourceForRecord(record.sourcePath, candidates, runtime.extensions);
        const packagePath = record?.originalPackagePath && canonicalSourcePath(record.originalPackagePath);
        const aliasedSource =
          !source && packagePath
            ? candidates.find(({ installedSource }) => canonicalSourcePath(installedSource.source_path) === packagePath)
            : undefined;
        const instance = (source ?? aliasedSource)?.instance;
        return {
          code: extensionReloadRequiredCode,
          extensionId,
          message: "The extension needs to be reloaded.",
          severity: "error" as const,
          ...(instance && { metadata: { instanceId: instance.id } }),
        };
      }),
    ],
  };
};

const readOnlyRejection = (
  body: CommandExecuteBody,
  projectId: string,
  runtime: ExtensionRuntime,
  command: RuntimeCommandRecord | undefined,
) => {
  if (!body.requireReadOnly) return;
  const resourceProject = body.resource?.projectId;
  if (resourceProject !== undefined && resourceProject !== projectId)
    return { code: "command_resource_outside_project", reason: "The command resource belongs to another project." };
  const notRead = { code: "command_read_required", reason: "This command is no longer declared as a background read." };
  if (
    command?.readOnly !== true ||
    command.mutating ||
    command.confirmation ||
    command.resourceMutation ||
    command.copyResultToClipboard
  )
    return notRead;
  const createCommands = declaredCreateCommandIds({
    views: runtime.views.map(({ extensionId, contribution }) => ({ extensionId, body: contribution.body })),
    keybindings: runtime.keybindings.map(({ extensionId, contribution, action }) => ({
      extensionId,
      layer: contribution.layer,
      action,
    })),
  });
  if ([...createCommands].some((id) => canonicalRuntimeId(runtime, id) === command.id)) return notRead;
};

const executeCommand = async (
  deps: ExtensionsRouteDeps,
  input: {
    projectId: string;
    commandId: string;
    body: CommandExecuteBody;
    signal?: AbortSignal;
    resourceLinksReadOnly?: boolean;
    expectedRuntime?: ExtensionRuntime;
    onChunk?: (chunk: JsonValue) => Promise<void>;
  },
  snapshot: ProjectExtensionRuntimeSnapshot,
  cleanupWorkspaceId?: string,
) => {
  if (input.expectedRuntime && input.expectedRuntime !== snapshot.runtime)
    throw new Error("Resource provider changed during the read.");
  const { body, projectId } = input;
  const { workbenchOrigin: rawWorkbenchOrigin, ...runnerMetadata } = body.metadata ?? {};
  const commandId = canonicalRuntimeId(snapshot.runtime, input.commandId);
  const command = snapshot.runtime.commands.find((candidate) => candidate.id === commandId);
  const handler = command ?? snapshot.runtime.privateHandlers.find((candidate) => candidate.id === commandId);
  if (!handler) throw new ExtensionCommandNotFoundError(commandId);
  const rejection = readOnlyRejection(body, projectId, snapshot.runtime, command);
  if (rejection) {
    const outcome: CommandOutcome = { ok: false, status: "rejected", ...rejection };
    return { commandId, extensionId: handler.extensionId, eventIds: [], events: [], outcome };
  }
  if (body.source === "automation" && !command?.automation) {
    const outcome: CommandOutcome = {
      ok: false,
      status: "rejected",
      code: "automation_scope_denied",
      reason: "Command is no longer exposed to automation.",
    };
    return { commandId, extensionId: handler.extensionId, eventIds: [], events: [], outcome };
  }

  const workspace = body.workspaceId
    ? await createReadBoundary(input.signal)(() => deps.workspaceService.get(body.workspaceId!))
    : await createReadBoundary(input.signal)(() => deps.workspaceService.getDefault(projectId));
  if (body.workspaceId && (!workspace || workspace.project_id !== projectId))
    throw new CommandWorkspaceNotFoundError(body.workspaceId);
  const eventIds = new Set<string>();
  const eventKeys = new Set<string>();
  const events: NonNullable<CommandExecuteResponse["events"]> = [];
  const reloadRequired = new Map<string, string>();
  const runner = createCommandRunner(snapshot.runtime, {
    guardInvocation: runtimeInvocationGuard(snapshot),
    authorizeInvocation: authorizeRuntimeInvocation(snapshot),
    onExtensionReloadRequired: (extensionId, reason) => reloadRequired.set(canonicalExtensionId(extensionId), reason),
    createLogger: createExtensionLogger,
    onDidDispatchEvent: (id, refresh) => {
      eventIds.add(id);
      const event = { ...queryChangeEnvelopeSchema.parse({ ...refresh, projectId }), id };
      // A subscription may stay open for the lifetime of a visible view. Its
      // refresh events must reach queries now, including repeated mutations
      // with the same envelope; response deduplication is only for finite calls.
      if (input.onChunk) {
        const { id: eventId, ...scope } = event;
        publishExtensionEventNotifications(deps.eventBus, snapshot.runtime, eventId, scope);
      }
      const key = JSON.stringify(event);
      // Repeated hooks still run; consumers need each distinct invalidation only once.
      if (!eventKeys.has(key)) {
        eventKeys.add(key);
        events.push(event);
      }
    },
    buildEnvironment: (environment) =>
      createCommandEnvironment(deps, snapshot.enabledSources, {
        ...environment,
        cleanupWorkspaceId,
        resourceLinksReadOnly: input.resourceLinksReadOnly,
        workbenchOrigin:
          body.source === "dashboard" &&
          body.slot?.kind === "renderer" &&
          handler.extensionId === "pstdio.session-browser" &&
          (body.params?.action as { type?: string } | undefined)?.type === "submit"
            ? submittedWorkbenchOrigin(rawWorkbenchOrigin, projectId)
            : undefined,
        artifactMounts: snapshot.runtime.artifactMounts,
        project: snapshot.project,
        settings: snapshot.runtime.settings,
      }),
  });
  const versions = body.metadata?.fileStorageVersions;
  const expected = versions === undefined ? undefined : z.record(z.string(), z.string()).parse(versions);
  const params = command
    ? { ...resolveCommandResourceParams(command.params, body.params, { resource: body.resource }), ...body.params }
    : body.params;
  const execute = () =>
    runner.execute({
      commandId,
      projectId,
      workspaceId: workspace?.id,
      workspaceDir: workspace ? resolveCommandWorkspaceDir(workspace) : undefined,
      params: params as JsonObject | undefined,
      resource: body.resource as never,
      attachment: body.attachment as never,
      slot: body.slot as never,
      source: body.source ?? "api",
      metadata: Object.keys(runnerMetadata).length ? (runnerMetadata as JsonObject) : undefined,
      signal: input.signal,
      onChunk: input.onChunk,
    });
  const observed = expected
    ? await withStorageObservation(expected, execute)
    : { value: await execute(), versions: undefined };
  let outcome: CommandOutcome & { data?: CommandExecuteResponse["outcome"]["data"] } = withReloadRequired(
    observed.value,
    reloadRequired,
    snapshot,
  );
  if (observed.versions && outcome.ok)
    outcome = {
      ...outcome,
      data: { ...outcome.data, fileStorageVersions: { ...expected, ...observed.versions } },
    };
  if (!input.onChunk) {
    for (const { id: eventId, ...refresh } of events)
      publishExtensionEventNotifications(
        deps.eventBus,
        snapshot.runtime,
        eventId,
        refresh,
        body.source !== "dashboard",
      );
  }
  return { commandId, extensionId: handler.extensionId, eventIds: [...eventIds], events, outcome };
};

export const executeProjectExtensionCommand = (
  deps: ExtensionsRouteDeps,
  input: Parameters<typeof executeCommand>[1],
) =>
  deps.projectService.work.run(
    input.projectId,
    (signal) =>
      runWithRuntimeSnapshot(
        () => createReadBoundary(signal)(() => deps.extensionRuntimeCatalog.get(input.projectId)),
        { signal, streaming: Boolean(input.onChunk) },
        (snapshot, commandSignal) => executeCommand(deps, { ...input, signal: commandSignal }, snapshot),
      ),
    input.signal,
    { cancelOnFreeze: Boolean(input.onChunk) },
  );

/** Run a registered disposer while project removal holds the work gate. */
export const executeWorkspaceCleanupCommand = (
  deps: ExtensionsRouteDeps,
  input: Parameters<typeof executeCommand>[1] & { cleanupOwnerId: string },
) =>
  deps.projectService.work.readDuringCleanup(input.projectId, () =>
    runWithRuntimeSnapshot(
      () => deps.extensionRuntimeCatalog.get(input.projectId),
      { signal: input.signal },
      (snapshot, signal) => {
        const id = canonicalRuntimeId(snapshot.runtime, input.commandId);
        const command = snapshot.runtime.commands.find((candidate) => candidate.id === id);
        if (command?.extensionId !== input.cleanupOwnerId)
          throw new Error("Workspace cleanup command does not belong to the allocating tool.");
        return executeCommand(deps, { ...input, commandId: id, signal }, snapshot, input.body.workspaceId);
      },
    ),
  );
