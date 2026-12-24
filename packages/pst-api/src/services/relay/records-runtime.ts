import type { LiveConnection } from "pst-sync/relay";
import { AccountRequestError } from "../account/native-account";
import type { ContinueProjectSync } from "../account/native-account-commands";
import { createDeviceCommandCaller } from "./device-command-call";
import { startDeviceCommands } from "./device-commands";
import { documentProgress } from "./document-progress";
import { projectSyncStatus } from "./project-status";
import { createProjectSyncRetry, type ProjectSyncRetry } from "./project-sync-retry";
import { startRecordsProjectSync } from "./records-project-sync";
import type { RelayRuntimeInput, RelayWorkbench } from "./runtime";
import { createWorkbenchConnections } from "./workbench-connections";
import { type createWorkbenchAccess, createWorkbenchUpdates } from "./workbench-updates";

export const startRecordsRelayRuntime = async (input: RelayRuntimeInput) => {
  const { deps } = input;
  const records = deps.recordsService;
  if (!records) throw new Error("Records relay requires the actual Records service");
  const workbenches = new Map<string, RelayWorkbench>();
  const access = new Map<string, ReturnType<typeof createWorkbenchAccess>>();
  const live = new Map<string, LiveConnection>();
  const connections = new Map<string, never>();
  const controller = new AbortController();
  const statusChanged = (id: string) => {
    if (!controller.signal.aborted) input.statusChanged?.(id);
  };
  const common = (config: RelayWorkbench) => ({
    config,
    deps,
    records,
    access: access.get(config.workbenchId)!,
    live: live.get(config.workbenchId)!,
    signal: controller.signal,
    statusChanged: () => statusChanged(config.workbenchId),
  });
  const owners = createWorkbenchConnections((config) => startRecordsProjectSync(common(config)));
  const commands = createWorkbenchConnections((config) => startDeviceCommands(common(config)));
  const lifecycleOwners = [owners, commands];
  const refresh = async () => {
    if (controller.signal.aborted) return;
    for (const config of workbenches.values()) {
      owners.ensure(config);
      commands.ensure(config);
      statusChanged(config.workbenchId);
    }
  };
  const updates = createWorkbenchUpdates({
    deps,
    workbenches,
    access,
    live,
    connections,
    lifecycleOwners,
    stopConnection: async () => {
      throw new Error("Records runtime cannot own a legacy stream");
    },
    signal: controller.signal,
    statusChanged,
    refresh,
    denied: input.denied,
    liveProtocolVersion: 3,
  });
  const retry = createProjectSyncRetry({ refresh, owners: { records: owners }, extensions: connections });
  const retrySource: ProjectSyncRetry = (projectId, sourceId, requireCurrent) =>
    retry(projectId, sourceId === "private" ? "records" : sourceId, requireCurrent);
  const stop = records.subscribeProjectChanges((event) => {
    if (workbenches.has(event.projectId)) statusChanged(event.projectId);
  });
  return {
    call: createDeviceCommandCaller(commands.get),
    update: updates.update,
    withdraw: updates.withdraw,
    retry: retrySource,
    async continueProjectSync(choice: Parameters<ContinueProjectSync>[0]) {
      const project = workbenches.get(choice.projectId);
      const owner = owners.get(choice.projectId);
      if (
        !project ||
        !owner ||
        project.environmentId !== choice.deviceId ||
        project.managerOrigin !== choice.managerOrigin ||
        (project.userId ?? project.accountId) !== choice.accountId
      )
        throw new AccountRequestError("This device is no longer connected to the project");
      await owner.continueFromThisDevice(choice.sourceId, choice.continuationId);
    },
    async status(projectId: string) {
      const channel = live.get(projectId);
      if (channel?.status().protocolUnsupported)
        throw new AccountRequestError(
          "Update Prompt Studio or the relay to continue Cloud sync: the live channel version is unsupported.",
        );
      if (channel?.status().controlRefused)
        throw new AccountRequestError(
          "The relay's rate limits prevent Cloud subscriptions. Ask its operator to enable live requests, then reconnect Cloud.",
        );
      const owner = owners.get(projectId);
      const statuses = owner?.spaceStatuses().map((space) => ({ ...space, ...documentProgress([space], true) })) ?? [
        {
          firstDownloaded: false,
          downloaded: false,
          pending: false,
          needsAttention: false,
          connected: false,
          busy: false,
        },
      ];
      const error = (await owner?.status())?.error;
      const toolSetup = owner?.toolSetup();
      return {
        ...projectSyncStatus(statuses),
        ...(toolSetup && { toolSetup }),
        sources: statuses.map((status, index) => ({
          id: index === 0 ? "records" : "private",
          name: index === 0 ? "Project Records" : "Private Records",
          canRetry: !!owner,
          ...status,
          phase: status.downloaded && !status.busy ? ("ready" as const) : ("synchronizing-records" as const),
          ...(error && { error }),
          files: [],
        })),
      };
    },
    async close() {
      stop();
      controller.abort();
      for (const owner of lifecycleOwners) owner.close();
      for (const owner of access.values()) owner.close();
      access.clear();
      const results = await Promise.allSettled([updates.done(), ...lifecycleOwners.map((owner) => owner.done())]);
      for (const channel of live.values()) channel.close();
      const sockets = await Promise.allSettled([...live.values()].map((channel) => channel.done));
      live.clear();
      const errors = [...results, ...sockets]
        .filter((result) => result.status === "rejected")
        .map((result) => result.reason);
      if (errors.length) throw new AggregateError(errors, "Records relay shutdown failed");
    },
  };
};
