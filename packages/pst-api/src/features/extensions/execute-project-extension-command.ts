import {
  type CommandExecuteBody,
  type CommandExecuteResponse,
  type CommandOutcome,
  type JsonObject,
  type JsonValue,
  queryChangeEnvelopeSchema,
  resolveCommandResourceParams,
} from "pst-api-contracts";
import { canonicalExtensionId, extensionReloadRequiredCode } from "pst-api-contracts/extension-host";
import {
  canonicalRuntimeId,
  createCommandRunner,
  createReadBoundary,
  type ExtensionRuntime,
  type RuntimeCommandRecord,
} from "pst-extensions";
import { declaredCreateCommandIds } from "pst-extensions/workbench";
import { z } from "zod";
import { withStorageObservation } from "../../services/shared-files/storage-observation";
import { submittedWorkbenchOrigin } from "../sessions/workbench-context";
import { createCommandEnvironment } from "./command-environment";
import type { ExtensionsRouteDeps } from "./deps";
import { publishExtensionEventNotifications } from "./extension-event-notifications";
import { createExtensionLogger, logCommandFailure } from "./extension-logger";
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

const automationRejection = (body: CommandExecuteBody, command?: RuntimeCommandRecord) =>
  body.source === "automation" && !command?.automation
    ? { code: "automation_scope_denied", reason: "Command is no longer exposed to automation." }
    : undefined;

const commandAuthority = (
  deps: ExtensionsRouteDeps,
  input: {
    projectId: string;
    authority?: import("pst-api-contracts/extension-kernel").InvocationAuthority;
    body: CommandExecuteBody;
  },
  requiresOwnerConfirmation?: boolean,
) => {
  const authority = input.authority ?? deps.invocationAuthority?.anonymous(input.projectId);
  if (authority && authority.projectId !== input.projectId) throw new Error("Invocation authority project mismatch.");
  const isOwner = authority?.subject?.kind === "human";
  if (requiresOwnerConfirmation && !isOwner) {
    return {
      rejection: {
        code: "owner_confirmation_required",
        reason: "Run this action directly in the Prompt Studio desktop app.",
      },
    };
  }
  if (input.body.ownerConfirmed && isOwner && !requiresOwnerConfirmation)
    return { authority: deps.invocationAuthority?.anonymous(input.projectId) };
  return { authority };
};

const rendererApproval = (ownerBrowser: boolean | undefined, body: CommandExecuteBody, extensionId: string) =>
  Boolean(
    ownerBrowser &&
      body.slot?.kind === "renderer" &&
      extensionId === "pstdio.session-browser" &&
      (body.params?.action as { type?: string } | undefined)?.type === "approve",
  );

const executeCommand = async (
  deps: ExtensionsRouteDeps,
  input: {
    projectId: string;
    commandId: string;
    body: CommandExecuteBody;
    authority?: import("pst-api-contracts/extension-kernel").InvocationAuthority;
    signal?: AbortSignal;
    runId?: string;
    authoritySignal?: AbortSignal;
    resourceLinksReadOnly?: boolean;
    ownerBrowser?: boolean;
    protectInputs?: boolean;
    expectedRuntime?: ExtensionRuntime;
    onChunk?: (chunk: JsonValue) => Promise<void>;
  },
  snapshot: ProjectExtensionRuntimeSnapshot,
) => {
  if (input.expectedRuntime && input.expectedRuntime !== snapshot.runtime)
    throw new Error("Resource provider changed during the read.");
  const { body, projectId } = input;
  const { workbenchOrigin: rawWorkbenchOrigin, ...runnerMetadata } = body.metadata ?? {};
  const commandId = canonicalRuntimeId(snapshot.runtime, input.commandId);
  const command = snapshot.runtime.commands.find((candidate) => candidate.id === commandId);
  const handler = command ?? snapshot.runtime.privateHandlers.find((candidate) => candidate.id === commandId);
  if (!handler) throw new ExtensionCommandNotFoundError(commandId);
  const { authority, rejection: denied } = commandAuthority(deps, input, command?.requiresOwnerConfirmation);
  const rejection =
    denied ?? readOnlyRejection(body, projectId, snapshot.runtime, command) ?? automationRejection(body, command);
  if (rejection) {
    const outcome: CommandOutcome = { ok: false, status: "rejected", ...rejection };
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
  // Automation runs can stay open for hours, such as a Slack gateway reporting its status.
  // Their refresh events must reach open views while they run, not only when they finish.
  const publishLive = Boolean(input.onChunk) || body.source === "automation";
  const approvalFromRenderer = rendererApproval(input.ownerBrowser, body, handler.extensionId);
  const runner = createCommandRunner(snapshot.runtime, {
    guardInvocation: runtimeInvocationGuard(snapshot, input.authoritySignal),
    authorizeInvocation: authorizeRuntimeInvocation(snapshot),
    onExtensionReloadRequired: (extensionId, reason) => reloadRequired.set(canonicalExtensionId(extensionId), reason),
    createLogger: createExtensionLogger,
    onCommandFailure: logCommandFailure,
    onDidDispatchEvent: (id, refresh) => {
      eventIds.add(id);
      const event = { ...queryChangeEnvelopeSchema.parse({ ...refresh, projectId }), id };
      // A subscription may stay open for the lifetime of a visible view. Its
      // refresh events must reach queries now, including repeated mutations
      // with the same envelope; response deduplication is only for finite calls.
      if (publishLive) {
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
        runId: input.runId,
        ownerApproval: approvalFromRenderer && environment.extensionId === handler.extensionId,
        protectInputs: input.protectInputs || approvalFromRenderer,
        invocationAuthority: authority,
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
  if (!publishLive) {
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
        { signal, streaming: Boolean(input.onChunk), commandId: input.commandId },
        (snapshot, commandSignal) => executeCommand(deps, { ...input, signal: commandSignal }, snapshot),
      ),
    input.signal,
    { cancelOnFreeze: Boolean(input.onChunk) },
  );
