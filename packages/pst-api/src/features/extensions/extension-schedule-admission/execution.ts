import type { ExtensionLoggerApi, JsonObject, Localizable } from "pstdio-api-contracts/extension-kernel";
import { createCommandRunner, type RuntimeScheduleRecord } from "pstdio-extensions";
import { createCommandEnvironment } from "../command-environment";
import type { ExtensionsRouteDeps } from "../deps";
import { createExtensionLogger, logCommandFailure } from "../extension-logger";
import type { ProjectExtensionRuntimeSnapshot } from "../project-extension-runtime-snapshot";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "../project-runtime-execution";
import type { RunContext } from "../scheduler";
import { automationRunId } from "./occurrence";

const scheduleTitle = (title: Localizable<string>) =>
  typeof title === "string" ? title : (title.default ?? title.$l10n);

export const scheduleInputsCurrent = (
  before: ProjectExtensionRuntimeSnapshot,
  after: ProjectExtensionRuntimeSnapshot,
  schedule: RuntimeScheduleRecord,
) => {
  const declaration = after.runtime.schedules.find((candidate) => candidate.id === schedule.id);
  const command = before.runtime.commands.find((candidate) => candidate.id === schedule.commandId);
  if (!command || JSON.stringify(declaration) !== JSON.stringify(schedule)) return false;
  // Unchanged sources retain their imported definition across catalog rebuilds.
  return [schedule.extensionId, command.extensionId].every((id) => {
    const previous = before.runtime.extensions.find((extension) => extension.id === id);
    const current = after.runtime.extensions.find((extension) => extension.id === id);
    return (
      previous && current && previous.definition === current.definition && previous.sourcePath === current.sourcePath
    );
  });
};

export const executeScheduledCommand = async (input: {
  deps: ExtensionsRouteDeps;
  snapshot: ProjectExtensionRuntimeSnapshot;
  schedule: RuntimeScheduleRecord;
  workspaceId?: string;
  ctx: RunContext;
  extensionLogger?: ExtensionLoggerApi;
  dispatch: (execute: () => Promise<boolean>, contextCurrent: () => Promise<boolean>) => Promise<boolean>;
}) => {
  const { deps, snapshot, schedule, ctx } = input;
  const projectId = snapshot.project.id;
  const occurrence = ctx.runId.startsWith("run:")
    ? ctx.runId
    : automationRunId(projectId, schedule.id, ctx.scheduledFor.toISOString());
  const resolveWorkspace = () =>
    input.workspaceId ? deps.workspaceService.get(input.workspaceId) : deps.workspaceService.getDefault(projectId);
  const workspace = await resolveWorkspace();
  const executionIdentity = (value: typeof workspace) =>
    value
      ? JSON.stringify([
          value.id,
          value.project_id,
          value.root_path,
          value.execution_kind,
          value.provider_id,
          value.provider_ref_json,
          value.provider_state,
          value.archived,
          value.deleted_at,
          value.initializing,
        ])
      : null;
  const preparedIdentity = executionIdentity(workspace);
  if (input.workspaceId && !workspace) throw new Error("Scheduled workspace no longer exists.");
  if (workspace && workspace.project_id !== projectId) throw new Error("Workspace does not belong to this project.");
  const execute = (signal?: AbortSignal) =>
    runWithRuntimeSnapshot(
      () => deps.extensionRuntimeCatalog.get(projectId),
      { signal, commandId: schedule.commandId, extensionId: schedule.extensionId },
      async (latest, dispatchSignal) => {
        if (
          !scheduleInputsCurrent(snapshot, latest, schedule) ||
          executionIdentity(await resolveWorkspace()) !== preparedIdentity
        )
          return false;
        const runner = createCommandRunner(latest.runtime, {
          guardInvocation: runtimeInvocationGuard(latest),
          authorizeInvocation: authorizeRuntimeInvocation(latest),
          logger: input.extensionLogger,
          onCommandFailure: logCommandFailure,
          createLogger: input.extensionLogger ? () => input.extensionLogger! : createExtensionLogger,
          buildEnvironment: (ids) =>
            createCommandEnvironment(deps, latest.enabledSources, {
              artifactMounts: latest.runtime.artifactMounts,
              extensionId: ids.extensionId,
              name: ids.name,
              project: latest.project,
              projectId: ids.projectId,
              workspaceDir: ids.workspaceDir,
              workspaceId: ids.workspaceId,
              settings: latest.runtime.settings,
              runId: occurrence,
              scheduleOccurrence: occurrence,
            }),
        });
        const outcome = await authorizeRuntimeInvocation(latest)(schedule.extensionId, () =>
          runner.execute({
            signal: dispatchSignal,
            commandId: schedule.commandId,
            projectId,
            params: (schedule.params ?? {}) as JsonObject,
            workspaceId: workspace?.id,
            workspaceDir: workspace?.execution_kind === "local" ? (workspace.root_path ?? undefined) : undefined,
            source: "schedule",
            metadata: {
              reason: ctx.reason,
              runId: ctx.runId,
              scheduleId: schedule.id,
              scheduleTitle: scheduleTitle(schedule.title),
              scheduledFor: ctx.scheduledFor.toISOString(),
            },
          }),
        );
        if (!outcome.ok)
          throw new Error(
            `Extension schedule command "${schedule.commandId}" failed: ${outcome.reason ?? outcome.status ?? "unknown error"}`,
          );
        return true;
      },
    );
  return input.dispatch(
    () => deps.projectService?.work?.run(projectId, execute, undefined, { cancelOnFreeze: true }) ?? execute(),
    async () => executionIdentity(await resolveWorkspace()) === preparedIdentity,
  );
};
