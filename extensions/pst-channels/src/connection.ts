import { fileURLToPath } from "node:url";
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
import { gatewayFrameReader, slackTeamId, slackTokenVariable } from "./gateway-protocol";
import {
  type Connection,
  channelsChanged,
  type Health,
  readConnection,
  reconcileInterruptedDeliveries,
  writeConnection,
} from "./store";

const supervisorCommandId = "pstdio.channels.command.supervise";
const connectionChanged = (ctx: ExtensionContextBase) => ctx.events.emit(channelsChanged, { section: "connections" });

const executor = async (ctx: ExtensionContextBase) => {
  const sync = await ctx.account.projectSyncStatus();
  if (sync.state !== "local") throw new Error("Slack connections require a local project on this device.");
  const workspace = (await ctx.workspaces.list()).find((item) => item.isDefault || item.is_default);
  if (!workspace?.rootPath || (workspace.executionKind ?? workspace.execution_kind) !== "local") {
    throw new Error("Slack connections require a local project folder.");
  }
  const { deviceId } = await ctx.workspaces.getCapacity();
  return { deviceId, workspaceId: workspace.id, rootPath: workspace.rootPath };
};

const onAssignedDevice = async (ctx: ExtensionContextBase, connection: Connection) => {
  const current = await executor(ctx);
  if (connection.deviceId !== current.deviceId || connection.workspaceId !== current.workspaceId) {
    throw new Error("Open this connection on its assigned project device.");
  }
  return current.rootPath;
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

const begin = async (ctx: ExtensionContextBase, expectedRevision?: string) => {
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
  const next = { ...value, desired: true, health: "queued" as const, generation: value.generation + 1, runId: null };
  if (!(await writeConnection(ctx.storage, record, next))) {
    throw new Error("The connection changed. Reload it before starting.");
  }
  await connectionChanged(ctx);
  return queue(ctx, next);
};

const stop = async (ctx: ExtensionContextBase, expectedRevision?: string) => {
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
  const rootPath = await onAssignedDevice(ctx, existing);
  // The worker can beat enqueue's caller. Persist the run handle before starting any child.
  const current = existing.runId ? existing : await queue(ctx, existing);
  if (!current?.desired || current.generation !== generation || !current.runId) return;
  const running = await changeGeneration(ctx, generation, (value) =>
    value.desired && value.health === "queued" && value.runId === current.runId ? { health: "starting" } : undefined,
  );
  if (!running) return;
  return runGateway(ctx, running, rootPath);
};

const runGateway = async (ctx: CommandContext, running: Connection, rootPath: string) => {
  const { generation } = running;
  const child = ctx.process.spawn({
    command: [
      process.execPath,
      "--no-env-file",
      "--no-install",
      fileURLToPath(new URL("./gateway.ts", import.meta.url)),
      running.teamId,
      String(generation),
    ],
    env: { BUN_BE_BUN: "1" },
    envFromHost: [slackTokenVariable],
    workspaceId: running.workspaceId,
    cwd: rootPath,
    lifetime: "extension",
  });
  const checkFrame = gatewayFrameReader(running.teamId, generation);
  let health: Health = "offline";
  const requestStop = () => {
    void child.kill().catch(() => undefined);
  };
  ctx.signal.addEventListener("abort", requestStop, { once: true });
  const timeout = setTimeout(requestStop, 15_000);
  if (ctx.signal.aborted) requestStop();
  try {
    await child.started;
    for await (const event of child.events()) {
      if (event.type !== "stdout") continue;
      const frame = checkFrame(event.data);
      if (!frame) continue;
      clearTimeout(timeout);
      health = frame.health;
      const saved = await changeGeneration(ctx, generation, (value) => (value.desired ? { health } : undefined));
      if (!saved) break;
    }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    health = typeof code === "string" && code.startsWith("process_environment") ? "credential_unavailable" : "offline";
  } finally {
    clearTimeout(timeout);
    ctx.signal.removeEventListener("abort", requestStop);
    await child.kill();
    await child.treeExited;
  }
  // Verified is a live state. Unexpected child exit cannot continue to show it.
  if (health === "verified") health = "offline";
  if (!ctx.signal.aborted) {
    await changeGeneration(ctx, generation, (value) => (value.desired ? { health } : undefined));
  }
  return { health };
};

export const connectionCreateParams = {
  teamId: params.text({
    label: l10n("connections.team", "Slack workspace ID"),
    description: l10n(
      "connections.teamHelp",
      "Use the workspace ID beginning with T. Set CHANNELS_SLACK_BOT_TOKEN in the environment that starts Prompt Studio and grant it in Extensions.",
    ),
    required: true,
  }),
};

const revisionParams = {
  revision: params.text({ label: l10n("connections.revision", "Expected connection revision") }),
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
    const { deviceId, workspaceId } = await executor(ctx);
    const next = {
      schema: 1,
      teamId,
      deviceId,
      workspaceId,
      desired: false,
      generation: 0,
      health: "stopped",
      runId: null,
    } satisfies Connection;
    if (!(await writeConnection(ctx.storage, record, next)))
      throw new Error("This project already has a Slack connection.");
    await connectionChanged(ctx);
    return next;
  },
});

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
    if (record.revision !== revision || !(await writeConnection(ctx.storage, record, { ...value, teamId }))) {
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
    return value ? { ...value, revision: record.revision, productionSendsAvailable: false } : null;
  },
});

const start = defineCommand({
  id: "connections-start",
  title: l10n("connections.start", "Verify and start Slack"),
  cli: { path: ["connections", "start"] },
  params: revisionParams,
  run: (ctx, { revision }) => begin(ctx, revision),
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
    return begin(ctx);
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
  if (local && (await reconcileInterruptedDeliveries(ctx.storage))) {
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
  }
  if (!value.desired || !local) {
    if (value.desired || value.runId || value.health !== "stopped") await stop(ctx, record.revision);
    return;
  }
  if (!value.runId) {
    await queue(ctx, value);
    return;
  }
  const run = await ctx.automation.get(value.runId);
  if (run?.status === "queued" || run?.status === "running") return;
  if (!run || run.status === "cancelled" || run.error?.code === "host_restarted" || value.health === "offline") {
    await begin(ctx, record.revision);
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
