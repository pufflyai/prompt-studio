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
import { supportsTaskAuthority } from "./authorization";
import { reconcileBindingRetirements } from "./binding-approval";
import { runGateway } from "./gateway-process";
import { slackTeamId } from "./gateway-protocol";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  type Health,
  readConnection,
  reconcileInterruptedDeliveries,
  writeConnection,
} from "./store";

const supervisorCommandId = "pstdio.channels.command.supervise";
const connectionChanged = (ctx: ExtensionContextBase) => ctx.events.emit(channelsChanged, { section: "connections" });

const localWorkspace = async (ctx: ExtensionContextBase) => {
  const workspace = (await ctx.workspaces.list()).find((item) => item.isDefault || item.is_default);
  if (!workspace?.rootPath || (workspace.executionKind ?? workspace.execution_kind) !== "local") return;
  return { workspaceId: workspace.id, rootPath: workspace.rootPath };
};

const executor = async (ctx: ExtensionContextBase) => {
  const sync = await ctx.account.projectSyncStatus();
  if (sync.state !== "local") throw new Error("Slack connections require a local project on this device.");
  const workspace = await localWorkspace(ctx);
  if (!workspace) throw new Error("Slack connections require a local project folder.");
  const { deviceId } = await ctx.workspaces.getCapacity();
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
  if ((await ctx.account.projectSyncStatus()).state !== "local") return;
  const workspace = await localWorkspace(ctx);
  if (workspace?.workspaceId === connection.workspaceId) return workspace.rootPath;
};

const needConnection = async (ctx: ExtensionContextBase) => {
  const observed = await readConnection(ctx.storage);
  if (!observed.value) throw new Error("Add a Slack connection first.");
  return { record: observed.record, value: observed.value };
};

// Merge independent supervisor updates only while the same generation still owns the connection.
const changeGeneration = async (
  ctx: ExtensionContextBase,
  generation: number,
  patch: (current: Connection) => Partial<Connection> | undefined,
) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { record, value } = await readConnection(ctx.storage);
    if (!value || value.generation !== generation) return;
    const change = patch(value);
    if (!change) return;
    const next = { ...value, ...change };
    if (await writeConnection(ctx.storage, record, next)) {
      await connectionChanged(ctx);
      return next;
    }
  }
  throw new Error("The connection is busy. Reload it and try again.");
};

const queue = async (ctx: ExtensionContextBase, connection: Connection) => {
  const run = await ctx.automation.enqueue({
    command: supervisorCommandId,
    input: { params: { generation: connection.generation }, workspaceId: connection.workspaceId },
    key: `slack:${connection.generation}`,
  });
  const current = await changeGeneration(ctx, connection.generation, (value) =>
    value.desired && value.runId === null ? { runId: run.id } : undefined,
  );
  return current ?? (await readConnection(ctx.storage)).value;
};

export const startConnection = async (ctx: ExtensionContextBase, expectedRevision?: string) => {
  const { record, value } = await needConnection(ctx);
  await onAssignedDevice(ctx, value);
  if (expectedRevision && expectedRevision !== record.revision) {
    throw new Error("The connection changed. Reload it before starting.");
  }
  if (value.desired && !value.runId) return queue(ctx, value);
  const run = value.runId ? await ctx.automation.get(value.runId) : undefined;
  if (run?.status === "queued" || run?.status === "running") {
    if (value.desired) return value;
    throw new Error("Wait for the previous connection process to finish stopping.");
  }
  const generation = value.generation + 1;
  const next: Connection = {
    ...value,
    desired: true,
    health: "queued",
    generation,
    // Crash recovery starts a new worker for the same authorized connection.
    deliveryGeneration: value.desired ? connectionDeliveryGeneration(value) : generation,
    runId: null,
  };
  if (!(await writeConnection(ctx.storage, record, next))) {
    throw new Error("The connection changed. Reload it before starting.");
  }
  await connectionChanged(ctx);
  return queue(ctx, next);
};

export const stop = async (ctx: ExtensionContextBase, expectedRevision?: string) => {
  const { record, value } = await needConnection(ctx);
  // A stopped connection can be cleaned up on its original device even if project sync was enabled.
  if ((await ctx.workspaces.getCapacity()).deviceId !== value.deviceId) {
    throw new Error("Open this connection on its assigned project device.");
  }
  if (expectedRevision && expectedRevision !== record.revision) {
    throw new Error("The connection changed. Reload it before stopping.");
  }
  const stopping = { ...value, desired: false };
  if (!(await writeConnection(ctx.storage, record, stopping))) {
    throw new Error("The connection changed. Reload it before stopping.");
  }
  await connectionChanged(ctx);
  if (stopping.runId) {
    const active = await ctx.automation.get(stopping.runId);
    if (active?.status === "queued" || active?.status === "running") await ctx.automation.cancel(active.id);
  }
  return (
    (await changeGeneration(ctx, value.generation, (current) =>
      current.desired ? undefined : { health: "stopped", runId: null },
    )) ?? (await readConnection(ctx.storage)).value
  );
};

const supervisor = async (ctx: CommandContext, generation: number) => {
  const existing = (await readConnection(ctx.storage)).value;
  if (ctx.source !== "automation" || !existing?.desired || existing.generation !== generation) return;
  if ((await ctx.workspaces.getCapacity()).deviceId !== existing.deviceId) return;
  // The worker can beat enqueue's caller. Persist the run handle before starting any child.
  const current = existing.runId ? existing : await queue(ctx, existing);
  if (!current?.desired || current.generation !== generation || !current.runId) return;
  const running = await changeGeneration(ctx, generation, (value) =>
    value.desired && value.health === "queued" && value.runId === current.runId ? { health: "starting" } : undefined,
  );
  if (!running) return;
  const report = (health: Health) =>
    changeGeneration(ctx, generation, (value) => (value.desired ? { health } : undefined));
  const rootPath = await assignedRoot(ctx, running);
  ctx.signal.throwIfAborted();
  if (!rootPath) {
    await report("workspace_unavailable");
    return { health: "workspace_unavailable" };
  }
  return runGateway(ctx, running, rootPath, report);
};

export const connectionCreateParams = {
  teamId: params.text({
    label: l10n("connections.team", "Slack workspace ID"),
    description: l10n(
      "connections.teamHelp",
      "Use the workspace ID beginning with T. Check your Slack credentials in Settings → Channels or the extension’s environment access.",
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

const status = defineCommand({
  id: "status",
  title: l10n("connections.status", "Show Slack connection status"),
  cli: true,
  async run(ctx) {
    const { record, value } = await readConnection(ctx.storage);
    return value ? { ...value, revision: record.revision, productionSendsAvailable: supportsTaskAuthority(ctx) } : null;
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
  params: { generation: params.number({ required: true }) },
  run: (ctx, { generation }) => supervisor(ctx, generation),
});

const reconcileConnection = async (ctx: ExtensionContextBase) => {
  const { record, value } = await readConnection(ctx.storage);
  if (!value || (await ctx.workspaces.getCapacity()).deviceId !== value.deviceId) return;
  const local = (await ctx.account.projectSyncStatus()).state === "local";
  if (local) await reconcileBindingRetirements(ctx, record.revision);
  const workerIsActive = async (id: string) => {
    const run = await ctx.automation.get(id);
    return run?.status === "queued" || run?.status === "running";
  };
  if (local && (await reconcileInterruptedDeliveries(ctx.storage, workerIsActive))) {
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
  }
  if (!value.desired || !local) {
    if (value.desired || value.runId || value.health !== "stopped") await stop(ctx, record.revision);
    return;
  }
  if (
    value.health === "credential_unavailable" ||
    value.health === "wrong_workspace" ||
    value.health === "workspace_unavailable"
  )
    return;

  const run = value.runId ? await ctx.automation.get(value.runId) : undefined;
  if (run?.status === "queued" || run?.status === "running") return;
  // A backend crash can settle the host run without letting its handler replace
  // a persisted starting/verified value. The host owns cleanup of that invocation.
  if (!run || run.status === "cancelled" || run.status === "failed" || value.health === "offline") {
    const workspace = await localWorkspace(ctx);
    if (workspace?.workspaceId !== value.workspaceId) {
      await changeGeneration(ctx, value.generation, (current) =>
        current.desired ? { health: "workspace_unavailable" } : undefined,
      );
      return;
    }
    await startConnection(ctx, record.revision);
  }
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
  schedule: "* * * * *",
  command: reconcile.ref,
});
export const connectionOpened = defineHook({
  id: "project-opened",
  event: projectEvents.opened,
  run: reconcileConnection,
});
