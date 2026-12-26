import {
  type CommandContext,
  defineCommand,
  defineHook,
  defineSchedule,
  type ExtensionContextBase,
  l10n,
  params,
  projectEvents,
} from "@pstdio/sdk/extensions";
import { reconcileBindingRetirements } from "./binding-retirement";
import { gatewayHealth } from "./gateway-monitor";
import { slackTeamId } from "./gateway-protocol";
import { bounded, cleanupTimeoutMs } from "./gateway-timeout";
import { runProvider } from "./provider-worker";
import { status } from "./setup-status";
import { credentialsRestored } from "./slack-setup";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  connectionKey,
  connections,
  type Health,
  readConnection,
  reconcileInterruptedDeliveries,
  writeConnection,
} from "./store";

const supervisorCommandId = "pstdio.channels.command.supervise";
const connectionChanged = (ctx: ExtensionContextBase) => ctx.events.emit(channelsChanged, { section: "connections" });

const localWorkspace = async (ctx: ExtensionContextBase, deviceId: string) => {
  // Listing every workspace also reads account-backed history during startup.
  const workspace = await ctx.workspaces.getDefault();
  if (
    !workspace?.rootPath ||
    (workspace.device && workspace.device.id !== deviceId) ||
    workspace.initializing ||
    workspace.setupError ||
    (workspace.executionKind ?? workspace.execution_kind) !== "local"
  )
    return;
  return { workspaceId: workspace.id, rootPath: workspace.rootPath };
};

const executor = async (ctx: ExtensionContextBase) => {
  const { deviceId } = await ctx.workspaces.getDevice();
  const workspace = await localWorkspace(ctx, deviceId);
  if (!workspace) throw new Error("Open the project folder on the device running Slack.");
  return { deviceId, ...workspace };
};

export const onAssignedDevice = async (ctx: ExtensionContextBase, connection: Connection) => {
  const current = await executor(ctx);
  if (connection.deviceId !== current.deviceId || connection.workspaceId !== current.workspaceId) {
    throw new Error("Open this connection on its assigned project device.");
  }
  return current.rootPath;
};

const assignedRoot = async (ctx: ExtensionContextBase, connection: Connection) => {
  const workspace = await localWorkspace(ctx, connection.deviceId);
  if (workspace?.workspaceId === connection.workspaceId) return workspace.rootPath;
};

const needConnection = async (ctx: ExtensionContextBase, scope = "") => {
  const observed = await readConnection(ctx.storage, scope);
  if (!observed.value) throw new Error("Add a Slack connection first.");
  return { record: observed.record, value: observed.value };
};

// Two devices can independently choose the same generation before their first sync.
const sameGeneration = (current: Connection, expected: Connection) =>
  current.generation === expected.generation &&
  current.deviceId === expected.deviceId &&
  current.workspaceId === expected.workspaceId &&
  current.teamId === expected.teamId;

const changeGeneration = async (
  ctx: ExtensionContextBase,
  expected: Connection,
  patch: (current: Connection) => Partial<Connection> | undefined,
) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { record, value } = await readConnection(ctx.storage, expected.teamId);
    if (!value || !sameGeneration(value, expected) || value.runId !== expected.runId) return;
    const change = patch(value);
    if (!change) return;
    const next = { ...value, ...change };
    if (await writeConnection(ctx.storage, record, next)) {
      const { runId, generation, health: from } = value;
      if (from !== next.health) {
        ctx.logger.info("Channel gateway health changed.", { runId, generation, from, to: next.health });
      }
      await connectionChanged(ctx);
      return next;
    }
  }
  throw new Error("The connection is busy. Reload it and try again.");
};

const queue = async (ctx: ExtensionContextBase, connection: Connection) => {
  const run = await ctx.automation.enqueue({
    command: supervisorCommandId,
    input: {
      params: {
        generation: connection.generation,
        ...(connection.teamId.startsWith("@") ? { scope: connection.teamId } : {}),
      },
      workspaceId: connection.workspaceId,
    },
    key: `${connection.teamId.startsWith("@") ? connection.teamId : "slack"}:${connection.generation}`,
  });
  const current = await changeGeneration(ctx, connection, (value) =>
    value.desired && value.runId === null ? { runId: run.id } : undefined,
  );
  return current ?? (await readConnection(ctx.storage, connection.teamId)).value;
};

export const startConnection = async (ctx: ExtensionContextBase, expectedRevision?: string, scope = "") => {
  const { record, value } = await needConnection(ctx, scope);
  await onAssignedDevice(ctx, value);
  if (expectedRevision && expectedRevision !== record.revision) {
    throw new Error("The connection changed. Reload it before starting.");
  }
  if (value.desired && !value.runId && value.health === "queued") return queue(ctx, value);
  const run = value.runId ? await ctx.automation.get(value.runId) : undefined;
  if (run?.status === "queued" || run?.status === "running") {
    if (value.desired) return value;
    throw new Error("Wait for the previous connection process to finish stopping.");
  }
  const generation = value.generation + 1;
  const { editing: _editing, ...saved } = value;
  const next: Connection = {
    ...saved,
    desired: true,
    health: "queued",
    generation,
    // Crash recovery starts a new worker for the same authorized connection.
    deliveryGeneration:
      value.desired && (value.installation || value.health !== "provider_unavailable")
        ? connectionDeliveryGeneration(value)
        : generation,
    runId: null,
  };
  if (!(await writeConnection(ctx.storage, record, next))) {
    throw new Error("The connection changed. Reload it before starting.");
  }
  await connectionChanged(ctx);
  return queue(ctx, next);
};

export const stop = async (ctx: ExtensionContextBase, expectedRevision?: string, scope = "", reason?: "edit") => {
  const { record, value } = await needConnection(ctx, scope);
  if ((await ctx.workspaces.getDevice()).deviceId !== value.deviceId) {
    throw new Error("Open this connection on its assigned project device.");
  }
  if (expectedRevision && expectedRevision !== record.revision) {
    throw new Error("The connection changed. Reload it before stopping.");
  }
  const stopping = {
    ...value,
    desired: false,
    ...(value.installation ? { legacyRevoked: true } : {}),
    ...(reason === "edit" ? { editing: true as const } : {}),
  };
  if (!(await writeConnection(ctx.storage, record, stopping))) {
    throw new Error("The connection changed. Reload it before stopping.");
  }
  await connectionChanged(ctx);
  if (stopping.runId) {
    const active = await ctx.automation.get(stopping.runId);
    if (active?.status === "queued" || active?.status === "running") await ctx.automation.cancel(active.id);
  }
  return (
    (await changeGeneration(ctx, value, (current) =>
      current.desired ? undefined : { health: "stopped", runId: null },
    )) ?? (await readConnection(ctx.storage, scope)).value
  );
};

const supervisor = async (ctx: CommandContext, generation: number, scope = "") => {
  const existing = (await readConnection(ctx.storage, scope)).value;
  if (ctx.source !== "automation" || !existing?.desired || existing.generation !== generation) return;
  if ((await ctx.workspaces.getDevice()).deviceId !== existing.deviceId) return;
  // The worker can beat enqueue's caller. Persist the run handle before starting any child.
  const current = existing.runId ? existing : await queue(ctx, existing);
  if (!current?.desired || !sameGeneration(current, existing) || !current.runId) return;
  const subject = ctx.invocation.authority?.subject;
  if (subject?.kind === "automation" && subject.runId !== current.runId) return;
  const report = (health: Health, providerWorker?: string, installation?: string) =>
    changeGeneration(ctx, current, (value) => gatewayHealth(value, health, providerWorker, installation));
  const prepare = async () => {
    const running = await changeGeneration(ctx, current, (value) =>
      value.desired && value.health === "queued" ? { health: "starting" } : undefined,
    );
    return running ? { running, rootPath: await assignedRoot(ctx, running) } : null;
  };
  const prepared = await bounded(prepare(), 60_000);
  if (prepared === undefined) {
    ctx.logger.warn("Channel gateway preparation stalled.", { runId: current.runId });
    await bounded(report("offline"), cleanupTimeoutMs);
    return;
  }
  if (!prepared) return;
  const { running, rootPath } = prepared;
  ctx.signal.throwIfAborted();
  if (!rootPath) {
    await report("workspace_unavailable");
    return { health: "workspace_unavailable" };
  }
  return runProvider(ctx, running, report);
};

export const connectionCreateParams = {
  teamId: params.text({
    label: l10n("connections.team", "Slack workspace ID"),
    description: l10n(
      "connections.teamHelp",
      "Use the workspace ID beginning with T. Check your tokens in Settings → Channels → Slack.",
    ),
    required: true,
  }),
};

const revisionParams = {
  revision: params.text({ label: l10n("connections.revision", "Expected connection revision") }),
};

export const newSlackConnection = async (ctx: ExtensionContextBase, teamId: string): Promise<Connection> => {
  const { deviceId, workspaceId } = await executor(ctx);
  return { schema: 1, teamId, deviceId, workspaceId, desired: false, generation: 0, health: "stopped", runId: null };
};

const createConnection = defineCommand({
  id: "connections-create",
  title: l10n("connections.create", "Add Slack connection"),
  cli: { path: ["connections", "create"] },
  params: connectionCreateParams,
  async run(ctx, { teamId }) {
    if (!slackTeamId.test(teamId)) throw new Error("Enter a Slack workspace ID beginning with T.");
    const { record, value } = await readConnection(ctx.storage);
    if (value) throw new Error("This project already has a Slack connection.");
    const next = await newSlackConnection(ctx, teamId);
    if (!(await writeConnection(ctx.storage, record, next)))
      throw new Error("This project already has a Slack connection.");
    await connectionChanged(ctx);
    return next;
  },
});

export const changeSlackWorkspace = (value: Connection, teamId: string): Connection => {
  if (value.teamId === teamId) return value;
  const { inboundAppId: _previousApp, teamName: _name, ...connection } = value;
  return { ...connection, teamId };
};

const configureConnection = defineCommand({
  id: "connections-configure",
  title: l10n("connections.configure", "Change Slack workspace"),
  cli: { path: ["connections", "configure"] },
  params: {
    ...connectionCreateParams,
    revision: params.text({ label: l10n("connections.revision", "Expected connection revision"), required: true }),
  },
  async run(ctx, { teamId, revision }) {
    if (!slackTeamId.test(teamId)) throw new Error("Enter a Slack workspace ID beginning with T.");
    const { record, value } = await needConnection(ctx);
    await onAssignedDevice(ctx, value);
    if (value.desired || value.runId) throw new Error("Stop the Slack connection before changing the workspace.");
    if (
      record.revision !== revision ||
      !(await writeConnection(ctx.storage, record, changeSlackWorkspace(value, teamId)))
    ) {
      throw new Error("The connection changed. Reload it before editing.");
    }
    const saved = await needConnection(ctx);
    await connectionChanged(ctx);
    return { ...saved.value, revision: saved.record.revision };
  },
});

const start = defineCommand({
  id: "connections-start",
  title: l10n("connections.start", "Verify and start Slack"),
  cli: { path: ["connections", "start"] },
  params: revisionParams,
  run: (ctx, { revision }) => startConnection(ctx, revision),
});

const stopConnection = defineCommand({
  id: "connections-stop",
  title: l10n("connections.stop", "Stop Slack"),
  cli: { path: ["connections", "stop"] },
  params: revisionParams,
  run: (ctx, { revision }) => stop(ctx, revision),
});

const restart = defineCommand({
  id: "connections-restart",
  title: l10n("connections.restart", "Restart Slack"),
  cli: { path: ["connections", "restart"] },
  params: revisionParams,
  async run(ctx, { revision }) {
    await stop(ctx, revision);
    return startConnection(ctx);
  },
});

const supervise = defineCommand({
  id: "supervise",
  title: l10n("connections.supervise", "Supervise the Slack gateway"),
  automation: true,
  params: { generation: params.number({ required: true }), scope: params.text() },
  run: (ctx, { generation, scope }) => supervisor(ctx, generation, scope),
});

const reconcileOne = async (ctx: ExtensionContextBase, scope = "") => {
  const { record, value } = await readConnection(ctx.storage, scope);
  if (!value || (await ctx.workspaces.getDevice()).deviceId !== value.deviceId) return;
  await reconcileBindingRetirements(ctx);
  const workerIsActive = async (id: string) => {
    const run = await ctx.automation.get(id);
    return run?.status === "queued" || run?.status === "running";
  };
  if (await reconcileInterruptedDeliveries(ctx.storage, workerIsActive)) {
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
  }
  // Only an explicit disconnect clears the owner's intent. Account sync does not own this worker.
  if (!value.desired) {
    if (value.runId || value.health !== "stopped") await stop(ctx, record.revision, scope);
    return;
  }
  if (value.health === "wrong_workspace") return;
  const run = value.runId ? await ctx.automation.get(value.runId) : undefined;
  if (run?.status === "queued" || run?.status === "running") return;
  const workspace = await localWorkspace(ctx, value.deviceId);
  if (workspace?.workspaceId !== value.workspaceId) {
    await changeGeneration(ctx, value, (current) =>
      current.desired && current.health !== "workspace_unavailable" ? { health: "workspace_unavailable" } : undefined,
    );
    return;
  }
  if (value.health === "credential_unavailable" && !(await credentialsRestored(ctx, value))) return;
  await startConnection(ctx, record.revision, scope);
};

const reconcileConnection = async (ctx: ExtensionContextBase) => {
  for (const scope of await connections(ctx))
    await reconcileOne(ctx, scope).catch((error) => ctx.logger.warn("Channel reconciliation failed.", { err: error }));
};
const reconcile = defineCommand({
  id: "reconcile",
  title: l10n("connections.reconcile", "Reconcile the Slack gateway"),
  run: reconcileConnection,
});

export const connectionCommands = {
  createConnection,
  configureConnection,
  status,
  start,
  stopConnection,
  restart,
  supervise,
  reconcile,
};
export const connectionSchedule = defineSchedule({
  id: "reconcile",
  title: l10n("connections.reconcile", "Reconcile the Slack gateway"),
  deviceRecordKey: connectionKey,
  schedule: "* * * * *",
  command: reconcile.ref,
});
export const connectionOpened = defineHook({
  id: "project-opened",
  event: projectEvents.opened,
  run: reconcileConnection,
});
