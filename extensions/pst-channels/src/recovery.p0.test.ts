import { expect, jest, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import type { AutomationRun } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { channelsStorage } from "./channels-storage.fixture";
import { channelCommands } from "./commands";
import { connectionCommands } from "./connection";
import { cancelConnectionEdit, editConnection } from "./connection-edit";
import type { Delivery } from "./delivery";
import { monitorGateway } from "./gateway-monitor";
import { readBinding, writeBinding } from "./inbound-store";
import { channelSettings } from "./settings";
import {
  type Connection,
  deliveryJournal,
  readConnection,
  readDestination,
  stageDelivery,
  writeConnection,
} from "./store";
import { rememberUnsent } from "./unsent-claim";

const baseConnection: Connection = {
  schema: 1,
  teamId: "T123",
  workspaceId: "local-workspace",
  deviceId: "local-device",
  desired: true,
  generation: 1,
  health: "offline",
  runId: "terminal",
};

const automationRun = (id: string, status: AutomationRun["status"]): AutomationRun => ({
  id,
  status,
  commandId: "pstdio.channels.command.supervise",
  projectId: "proj-1",
  createdAt: new Date().toISOString(),
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
});

const setup = async (value?: Connection, previousRun = automationRun("terminal", "succeeded")) => {
  const storage = channelsStorage();
  if (value) await writeConnection(storage, (await readConnection(storage)).record, value);
  const local = value ?? baseConnection;
  const runs: string[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "test-project",
      invocation: {
        authority: {
          version: 1,
          projectId: "test-project",
          deviceId: local.deviceId,
          subject: { kind: "human", principalId: "owner" },
        },
      },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        getDevice: async () => ({ deviceId: local.deviceId, deviceName: "Local" }),
        getDefault: async () => ({ id: local.workspaceId, isDefault: true, rootPath: "/test", executionKind: "local" }),
      },
      automation: {
        async get(id) {
          return id === "terminal" ? previousRun : automationRun(id, "running");
        },
        async enqueue({ key }) {
          runs.push(key);
          return automationRun(key, "queued");
        },
      },
    },
  });
  ctx.commands.execute = (async (ref, input) => {
    if (ref.id !== "inspect") throw new Error("Unexpected command");
    const result = await ctx.process.run({
      command: ["inspect", (input?.params as { channelId: string }).channelId],
      envFromHost: ["CHANNELS_SLACK_BOT_TOKEN", "CHANNELS_SLACK_APP_TOKEN"],
    });
    if (result.exitCode !== 0) throw new Error("Could not verify Slack.");
    return { ok: true, status: "success", value: JSON.parse(result.stdout) };
  }) as typeof ctx.commands.execute;
  return { ctx, storage, runs };
};

const renderer = { rendererId: channelSettings.id };

test("Settings can disconnect on the assigned device while the folder is unavailable", async () => {
  const { ctx, storage, runs } = await setup(baseConnection);
  const getDefault = ctx.workspaces.getDefault;
  ctx.workspaces.getDefault = async () => null;
  const { values } = await channelSettings.body.query(ctx);
  await channelSettings.body.onApply(ctx, { renderer, values: { ...values, enabled: false } });
  ctx.workspaces.getDefault = getDefault;
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ desired: false, health: "stopped" });
  expect(runs).toEqual([]);
});

test("connect once with credentials, then configure channels separately", async () => {
  const { ctx, storage, runs } = await setup();
  const form = channelSettings.body;
  const initial = await form.query(ctx);
  expect(initial.credentialFields).toBeUndefined();
  const supported = await form.query(ctx, { renderer, supportsCredentialFields: true });
  expect(supported.actionBindings).toEqual([]);
  expect(supported.credentialFields?.CHANNELS_SLACK_BOT_TOKEN).toBe("Slack bot token");
  expect(supported.groups).toMatchObject([{ id: "connection", title: "Workspace", params: [] }]);
  const values = { ...supported.values };
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123" }),
    stderr: "",
  });
  await form.onApply(ctx, { renderer, values, validateOnly: true });
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toBeUndefined();
  await form.onApply(ctx, { renderer, values });
  expect(runs).toEqual(["slack:1"]);
  expect((await readConnection(storage)).value).toMatchObject({ teamId: "T123", desired: true });
  const active = await form.query(ctx, { renderer, supportsCredentialFields: true });
  await expect(
    form.onApply(ctx, { renderer, values: { ...active.values, enabled: false }, validateOnly: true }),
  ).rejects.toThrow("Edit connection");
  expect((await readDestination(storage, "default")).value).toBeUndefined();
  await expect(form.onApply(ctx, { renderer, values })).rejects.toThrow("changed");
  expect(active.values).toMatchObject({ enabled: true });
  expect(active.actionBindings.map((item) => item.id)).toEqual(["edit-connection"]);
  expect(active.credentialFields).toBeUndefined();
  const queued = await readConnection(storage);
  await writeConnection(storage, queued.record, { ...queued.value!, health: "verified" });
  expect((await form.query(ctx)).actionBindings.map((item) => item.id)).toEqual(["edit-connection", "add-source"]);
  expect(active.groups?.[0]?.params).toMatchObject([
    { id: "botToken", type: "readOnly", value: "••••••••" },
    { id: "appToken", type: "readOnly", value: "••••••••" },
  ]);
});

const connected: Connection = { ...baseConnection, health: "verified", inboundAppId: "A123", runId: "live" };
const editable = async () => {
  const fixture = await setup(connected);
  const cancelled: string[] = [];
  fixture.ctx.automation.cancel = async (id) => {
    cancelled.push(id);
    return automationRun(id, "cancelled");
  };
  fixture.ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", teamName: "Acme", appId: "A456" }),
    stderr: "",
  });
  const query = () => channelSettings.body.query(fixture.ctx, { renderer, supportsCredentialFields: true });
  const startEditing = async () => {
    const binding = (await query()).actionBindings.find((item) => item.id === "edit-connection");
    expect(binding).toMatchObject({ groupId: "connection" });
    await editConnection.run(fixture.ctx, { revision: String(binding?.params?.revision), confirmed: true });
  };
  return { ...fixture, cancelled, query, startEditing };
};

test("Edit connection warns, disconnects and unlocks the tokens until saving reconnects", async () => {
  const { ctx, storage, runs, cancelled, query, startEditing } = await editable();
  expect(editConnection.confirmation).toMatchObject({ kind: "delete", confirmedParam: "confirmed" });
  expect((await query()).credentialFields).toBeUndefined();
  await startEditing();
  expect(cancelled).toEqual(["live"]);
  expect((await readConnection(storage)).value).toMatchObject({
    desired: false,
    editing: true,
    health: "stopped",
    runId: null,
  });
  const editing = await query();
  expect(editing.credentialFields?.CHANNELS_SLACK_BOT_TOKEN).toBe("Slack bot token");
  expect(editing.groups?.map((group) => group.id)).toEqual(["connection", "connect"]);
  expect(editing.groups?.[0]?.description).toBeTruthy();
  expect(editing.groups?.[1]?.params.map((param) => param.id)).toEqual(["enabled"]);
  expect(editing.values).toMatchObject({ enabled: true });
  expect(editing.actionBindings.map((item) => item.id)).toEqual(["cancel-connection-edit"]);
  const values = editing.values ?? {};
  await channelSettings.body.onApply(ctx, { renderer, values, validateOnly: true });
  await channelSettings.body.onApply(ctx, { renderer, values });
  const saved = (await readConnection(storage)).value;
  expect(saved).toMatchObject({ desired: true, inboundAppId: "A456", teamName: "Acme" });
  expect(saved).not.toHaveProperty("editing");
  expect(runs).toEqual(["slack:2"]);
});

test("an interrupted edit explains how to retry disconnecting and unlock tokens", async () => {
  const { ctx, storage, startEditing, query } = await editable();
  const current = await readConnection(storage);
  await writeConnection(storage, current.record, { ...current.value!, health: "credential_unavailable" });
  const emit = ctx.events.emit;
  ctx.events.emit = async () => {
    throw new Error("interrupted");
  };
  await expect(startEditing()).rejects.toThrow("interrupted");
  expect((await readConnection(storage)).value).toMatchObject({ editing: true, desired: false, runId: "live" });
  const interrupted = await query();
  expect(interrupted.credentialFields).toBeUndefined();
  expect(interrupted.groups?.[0]?.description).toContain("Turn Connect off and save");
  const legacy = await channelSettings.body.query(ctx);
  expect(legacy.groups?.[0]?.description).toBe(interrupted.groups?.[0]?.description);
  ctx.events.emit = emit;
  await channelSettings.body.onApply(ctx, { renderer, values: { ...interrupted.values, enabled: false } });
  const saved = (await readConnection(storage)).value;
  expect(saved).toMatchObject({ desired: false, runId: null });
  expect(saved).not.toHaveProperty("editing");
  expect((await query()).credentialFields).toBeDefined();
});

test("starting Slack outside settings ends a connection edit", async () => {
  const { ctx, storage, query, startEditing } = await editable();
  await startEditing();
  await connectionCommands.start.run(ctx, {});
  expect((await readConnection(storage)).value).not.toHaveProperty("editing");
  expect((await query()).actionBindings.map((item) => item.id)).toContain("edit-connection");
});

test("Cancel editing reconnects with the saved tokens", async () => {
  const { ctx, storage, runs, query, startEditing } = await editable();
  await startEditing();
  const binding = (await query()).actionBindings.find((item) => item.id === "cancel-connection-edit");
  await cancelConnectionEdit.run(ctx, { revision: String(binding?.params?.revision) });
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, health: "queued" });
  expect((await readConnection(storage)).value).not.toHaveProperty("editing");
  expect(runs).toEqual(["slack:2"]);
});

test("Turning Slack off while editing leaves it disconnected", async () => {
  const { ctx, storage, runs, query, startEditing } = await editable();
  await startEditing();
  const { values } = await query();
  await channelSettings.body.onApply(ctx, { renderer, values: { ...values, enabled: false } });
  const saved = (await readConnection(storage)).value;
  expect(saved).toMatchObject({ desired: false, health: "stopped" });
  expect(saved).not.toHaveProperty("editing");
  expect((await query()).groups?.[0]?.description).toBe("Off");
  expect(runs).toEqual([]);
});

test("A stale Edit connection request changes nothing", async () => {
  const { ctx, storage, cancelled } = await editable();
  await expect(editConnection.run(ctx, { revision: "stale", confirmed: true })).rejects.toThrow("changed");
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, runId: "live" });
  expect(cancelled).toEqual([]);
});

test("older hosts explain how to supply missing credentials", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "credential_unavailable" });
  expect((await channelSettings.body.query(ctx)).groups?.[0]?.description).toContain("Update Prompt Studio");
});

test("a verified bot connection without an app token shows it is sending only, without setup hints", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "verified" }, automationRun("terminal", "running"));
  const host = await channelSettings.body.query(ctx, { renderer, supportsCredentialFields: true });
  expect(host.actionBindings.map((item) => item.id)).toEqual(["edit-connection"]);
  expect(host.groups?.[0]?.params).toMatchObject([
    { id: "botToken", value: "••••••••" },
    { id: "appToken", value: "Not set" },
  ]);
  expect(host.groups?.[0]?.description).toContain("Sending only");
});

test("invalid Slack credentials never start a connection", async () => {
  const { ctx, storage, runs } = await setup();
  ctx.process.run = async () => ({ exitCode: 1, stdout: "", stderr: "" });
  const form = channelSettings.body;
  const { values } = await form.query(ctx);
  await expect(form.onApply(ctx, { renderer, values: { ...values } })).rejects.toThrow("verify Slack");
  expect((await readConnection(storage)).value).toBeUndefined();
  expect(runs).toEqual([]);
});

test("switching workspaces does not retarget previously saved destinations", async () => {
  const { ctx, storage } = await setup({
    ...baseConnection,
    inboundAppId: "A123",
    desired: false,
    health: "stopped",
    runId: null,
  });
  await channelCommands.createDestination.run(ctx, { alias: "support", channelId: "C123" });
  ctx.process.run = async () => ({ exitCode: 0, stdout: JSON.stringify({ teamId: "T456" }), stderr: "" });
  const form = channelSettings.body;
  await form.onApply(ctx, { renderer, values: { ...(await form.query(ctx)).values, enabled: true } });
  expect((await readConnection(storage)).value?.inboundAppId).toBeUndefined();
  expect((await readConnection(storage)).value?.teamId).toBe("T456");
  expect((await readDestination(storage, "support")).value?.teamId).toBe("T123");
});

test("discovering Slack cannot move a concurrently started connection to another workspace", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, desired: false, health: "stopped", runId: null });
  const form = channelSettings.body;
  const values = { ...(await form.query(ctx)).values, enabled: true };
  ctx.process.run = async () => {
    await connectionCommands.start.run(ctx, {});
    return { exitCode: 0, stdout: JSON.stringify({ teamId: "T234" }), stderr: "" };
  };
  await expect(form.onApply(ctx, { renderer, values })).rejects.toThrow("changed");
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, teamId: "T123" });
});

test("an enabled connection with a finished offline worker starts a fresh generation", async () => {
  for (const command of [connectionCommands.start, connectionCommands.reconcile]) {
    const { ctx, storage, runs } = await setup(baseConnection);
    await command.run(ctx, {});
    expect(runs).toEqual(["slack:2"]);
    const state = (await readConnection(storage)).value;
    expect(state).toMatchObject({ runId: "slack:2", generation: 2, deliveryGeneration: 1, health: "queued" });
    await connectionCommands.start.run(ctx, {});
    expect(runs).toEqual(["slack:2"]);
  }
});

test("a temporary account outage cannot switch Slack off or duplicate its worker", async () => {
  const { ctx, storage, runs } = await setup(
    { ...baseConnection, health: "verified" },
    automationRun("terminal", "running"),
  );
  ctx.account.projectSyncStatus = async () => ({ state: "offline", offlineReady: false });
  await connectionCommands.reconcile.run(ctx, {});
  ctx.account.projectSyncStatus = async () => ({ state: "local", offlineReady: true });
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, health: "verified", runId: "terminal" });
  expect(runs).toEqual([]);
});

test("Slack recovers on the assigned device even when sync status cannot load", async () => {
  const { ctx, storage, runs } = await setup(baseConnection);
  ctx.workspaces.list = async () => {
    throw new Error("account history unavailable");
  };
  ctx.account.projectSyncStatus = async () => {
    throw new Error("account unavailable");
  };
  await connectionCommands.reconcile.run(ctx, {});
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, deliveryGeneration: 1 });
});

test("an explicitly restarted connection retires the previous delivery generation", async () => {
  const { ctx, storage } = await setup(baseConnection);
  await connectionCommands.restart.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ generation: 2, deliveryGeneration: 2 });
});

test("reconciliation finishes an interrupted stop without starting a gateway", async () => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, desired: false, health: "verified" });
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ desired: false, runId: null, health: "stopped" });
  expect(runs).toEqual([]);
});

test("reconciliation marks a stranded send uncertain and rejects an invalid disposition", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, desired: false, health: "stopped", runId: null });
  const delivery: Delivery = {
    id: "interrupted",
    revision: 1,
    destination: "updates",
    target: { teamId: "T123", channelId: "C123", generation: 1 },
    grantId: "test-grant",
    status: "sending",
    attempts: 1,
    receipt: null,
    error: null,
    retryAt: null,
    createdAt: 0,
  };
  await stageDelivery(storage, delivery, "synthetic message");
  await connectionCommands.reconcile.run(ctx, {});
  expect(await deliveryJournal(storage).read(delivery.id)).toMatchObject({ status: "uncertain", revision: 2 });
  await expect(
    channelCommands.resolve.run(ctx, { id: delivery.id, revision: 2, decision: "mistyped" }),
  ).rejects.toThrow("Choose");
  expect(await deliveryJournal(storage).read(delivery.id)).toMatchObject({ status: "uncertain", revision: 2 });
});

const failedRun = (code: string): AutomationRun => ({
  ...automationRun("terminal", "failed"),
  error: { code, message: "The supervisor ended unexpectedly.", retryable: false },
});

test.each([
  ["starting", "handler_threw"],
  ["verified", "backend_unavailable"],
  ["verified", "command_execution_failed"],
  ["queued", "handler_threw"],
] as const)("replaces a stranded %s supervisor after %s", async (health, code) => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health }, failedRun(code));
  await connectionCommands.reconcile.run(ctx, {});
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
  expect((await readConnection(storage)).value).toMatchObject({
    generation: 2,
    runId: "slack:2",
    health: "queued",
  });
});

test.each([
  "credential_unavailable",
  "wrong_workspace",
] as const)("a completed %s supervisor stays stopped until explicitly started", async (health) => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health }, failedRun("handler_threw"));
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toMatchObject({ generation: 1, health });
  await connectionCommands.start.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
});

test("an interrupted generation cannot restart in a missing project workspace", async () => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health: "verified" }, failedRun("handler_threw"));
  const getDefault = ctx.workspaces.getDefault;
  ctx.workspaces.getDefault = async () => null;
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toMatchObject({ generation: 1, health: "workspace_unavailable" });
  ctx.workspaces.getDefault = getDefault;
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
});

test("the supervisor records an invalid assigned workspace before trying to start a gateway", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  ctx.workspaces.getDefault = async () => null;
  ctx.process.spawn = () => {
    throw new Error("Cannot start a gateway without an assigned workspace");
  };
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe("workspace_unavailable");
});

for (const replacement of [null, { deviceId: "other" }, { workspaceId: "other" }, { runId: "new" }]) {
  test(`an exiting gateway reports offline only for its own worker, replacement ${JSON.stringify(replacement)}`, async () => {
    const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
    ctx.source = "automation";
    mockWorker(ctx, async (operation) => {
      if (operation === "start") return "verified";
      if (operation === "status") {
        const { record, value } = await readConnection(storage);
        expect(value?.health).toBe("verified");
        if (replacement && value) await writeConnection(storage, record, { ...value, ...replacement });
      }
      return "offline";
    });
    await connectionCommands.supervise.run(ctx, { generation: 1 });
    expect((await readConnection(storage)).value?.health).toBe(replacement ? "verified" : "offline");
  });
}

test("a synced copy cannot start a gateway for a different device’s workspace", async () => {
  const { ctx, storage, runs } = await setup(baseConnection);
  const workspace = await ctx.workspaces.getDefault();
  ctx.workspaces.getDefault = async () => ({
    ...workspace!,
    device: { id: "other", name: "Other", ownerId: "owner" },
  });
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, health: "workspace_unavailable" });
});

test("recovery after a folder outage queues a runnable worker even if enqueue was interrupted", async () => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health: "workspace_unavailable", runId: null });
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, health: "queued", runId: runs[0] });
  expect(runs).toHaveLength(1);
});

test("a worker on another device cannot change the assigned connection", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  ctx.process.spawn = () => {
    throw new Error("Cannot start the gateway on another device");
  };
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe("queued");
});

test.each([
  ["process_environment_unavailable", "credential_unavailable"],
  ["process_target_unavailable", "workspace_unavailable"],
] as const)("a %s start failure reports %s and stays paused", async (_code, health) => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  mockWorker(ctx, async () => health);
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  if (health === "workspace_unavailable") ctx.workspaces.getDefault = async () => null;
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value?.health).toBe(health);
  expect(runs).toEqual([]);
});

test("Settings uses the French bundle for connection status, controls and credentials", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "credential_unavailable" });
  const french = await Bun.file(new URL("../l10n/fr.json", import.meta.url)).json();
  const form = await channelSettings.body.query(ctx, { renderer, supportsCredentialFields: true, locale: "fr-CA" });
  const group = form.groups?.[0];
  expect(group?.description).toBeTruthy();
  expect(group?.description).toBe(french["settings.credentialUnavailable"]);
  expect(form.groups?.[1]?.params[0]?.name).toBe(french["settings.enabled"]);
  expect(form.credentialFields).toBeUndefined();
});

test("Slack lists only active sources for the current installation", async () => {
  const { ctx, storage } = await setup(
    { ...baseConnection, inboundAppId: "A123", health: "verified" },
    automationRun("terminal", "running"),
  );
  ctx.automation.cancel = async (id) => automationRun(id, "cancelled");
  const form = channelSettings.body;
  const binding = {
    schema: 1 as const,
    generation: 3,
    teamId: "T123",
    appId: "A123",
    channelId: "C123",
    workspaceId: baseConnection.workspaceId,
    enabled: true,
    senderIds: ["U123"],
    agentTarget: { agentId: "project-agent", revision: "r1" },
  };
  await writeBinding(storage, { ...binding, appId: "A999" });
  expect((await form.query(ctx)).groups?.map((group) => group.id)).toEqual(["connection", "connect", "sources"]);
  await writeBinding(storage, binding);
  const result = await form.query(ctx);
  expect(result.groups?.[3]).toMatchObject({ id: "C123", title: "Channel C123", defaultCollapsed: true });
  expect(result.actionBindings.find((action) => action.id === "edit-source")?.params).toMatchObject({
    allow: "U123",
    target: "supervisor/project-agent",
  });
  await form.onApply(ctx, { renderer, values: { ...result.values, enabled: false } });
  expect((await readBinding(storage, "C123")).value?.enabled).toBe(true);
  expect((await form.query(ctx)).actionBindings.map((action) => action.id)).toEqual(["edit-source", "remove-source"]);
});

test("editing a named destination rejects an obsolete audience", async () => {
  const { ctx, storage } = await setup(baseConnection);
  await channelCommands.createDestination.run(ctx, { alias: "support", channelId: "C123" });
  const [option] = await channelCommands.destinationAudience.run(ctx, { alias: "support" });
  expect(option?.label).toBe("T123 / C123");
  const change = { alias: "support", audience: option!.id, channelId: "C456" };
  await channelCommands.editDestination.run(ctx, change);
  await expect(channelCommands.editDestination.run(ctx, { ...change, channelId: "C789" })).rejects.toThrow("changed");
  expect((await readDestination(storage, "support")).value?.channelId).toBe("C456");
});

test("Slack discovers a workspace and app only after saving, and hides credentials on connection", async () => {
  const { ctx, storage } = await setup();
  const form = channelSettings.body;
  const query = { renderer, supportsCredentialFields: true };
  const values = { ...(await form.query(ctx, query)).values };
  let calls = 0;
  ctx.process.run = async (input) => {
    calls++;
    expect(input.envFromHost).toEqual(["CHANNELS_SLACK_BOT_TOKEN", "CHANNELS_SLACK_APP_TOKEN"]);
    expect(input.command.at(-1)).toBe("");
    return {
      exitCode: 0,
      stdout: JSON.stringify({ teamId: "T123", appId: "A123", teamName: "Example", channelName: "alerts" }),
      stderr: "",
    };
  };
  await form.onApply(ctx, { renderer, values, validateOnly: true });
  expect(calls).toBe(0);
  expect((await readConnection(storage)).value).toBeUndefined();
  await form.onApply(ctx, { renderer, values });
  expect((await readConnection(storage)).value).toMatchObject({ teamId: "T123", inboundAppId: "A123", desired: true });
  const connected = await form.query(ctx, query);
  expect(connected.credentialFields).toBeUndefined();
  expect(connected.groups?.[0]?.title).toBe("Example");
  expect(JSON.stringify(connected.groups)).not.toMatch(/Socket Mode|Thread replies|App ID|route generation/);
});
test("reconnecting the same workspace with only the bot clears inbound setup", async () => {
  const { ctx, storage } = await setup({
    ...baseConnection,
    desired: false,
    health: "stopped",
    runId: null,
    inboundAppId: "A123",
  });
  ctx.process.run = async () => ({ exitCode: 0, stdout: JSON.stringify({ teamId: "T123" }), stderr: "" });
  const form = channelSettings.body;
  const { values } = await form.query(ctx, { renderer, supportsCredentialFields: true });
  await form.onApply(ctx, { renderer, values: { ...values, channelId: "C123", enabled: true } });
  expect((await readConnection(storage)).value?.inboundAppId).toBeUndefined();
});

test("first-time Slack setup distinguishes bot verification, the default binding and Supervisor source", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "verified" }, automationRun("terminal", "running"));
  const form = channelSettings.body;
  const status = () => connectionCommands.status.run(ctx, {});
  const update = async (change: Partial<Connection>) => {
    const current = await readConnection(storage);
    await writeConnection(storage, current.record, { ...current.value!, ...change });
  };
  expect(await status()).toMatchObject({ health: "verified", defaultReplies: "send_only", supervisorAlerts: "off" });
  await update({ inboundAppId: "A123" });
  expect(await status()).toMatchObject({ defaultReplies: "no_default", supervisorAlerts: "off" });
  await channelCommands.createDestination.run(ctx, { alias: "default", channelId: "C123" });
  expect(await status()).toMatchObject({ defaultReplies: "needs_binding" });
  expect((await form.query(ctx)).groups?.[0]?.params.map((item) => item.id)).toEqual(["botToken", "appToken"]);
  const binding = {
    schema: 1 as const,
    generation: 1,
    workspaceId: baseConnection.workspaceId,
    teamId: "T123",
    channelId: "C123",
    appId: "A456",
    enabled: true,
    senderIds: ["U123"],
    harness: { harnessId: "test" },
  };
  await writeBinding(storage, binding);
  expect(await status()).toMatchObject({ defaultReplies: "needs_binding" });
  await writeBinding(storage, { ...binding, appId: "A123" });
  expect(await status()).toMatchObject({ defaultReplies: "bound", supervisorAlerts: "off" });
  await writeBinding(storage, { ...binding, appId: "A123", enabled: false });
  expect(await status()).toMatchObject({ defaultReplies: "needs_binding" });
});

test("unreadable setup records leave the connection status and disconnect control available", async () => {
  const { ctx, storage } = await setup(
    { ...baseConnection, health: "verified", inboundAppId: "A123" },
    automationRun("terminal", "running"),
  );
  const read = storage.records.get.bind(storage.records);
  const failed = projectRecordId(storage.records.projectId, "destination/default");
  storage.records.get = async (id) => {
    if (id === failed) throw new Error("storage unavailable");
    return read(id);
  };
  expect(await connectionCommands.status.run(ctx, {})).toMatchObject({
    health: "verified",
    defaultReplies: "unavailable",
    supervisorAlerts: "unavailable",
  });
  const form = await channelSettings.body.query(ctx);
  expect(form.groups?.[0]?.params.map((item) => item.id)).toEqual(["botToken", "appToken"]);
  expect(form.groups?.[1]?.params[0]).toMatchObject({ id: "enabled", defaultValue: true });
  expect(form.groups?.[2]).toMatchObject({ id: "sources", description: expect.any(String) });
  expect(form.actionBindings.map((item) => item.id)).toEqual(["edit-connection"]);
});

function mockWorker(ctx: Awaited<ReturnType<typeof setup>>["ctx"], state: (operation: string) => Promise<string>) {
  ctx.invocation = {
    ...ctx.invocation,
    authority: {
      version: 1,
      projectId: ctx.projectId,
      deviceId: baseConnection.deviceId,
      subject: {
        kind: "automation",
        deviceId: baseConnection.deviceId,
        runId: "terminal",
        commandRef: "pstdio.channels.command.supervise",
      },
    },
  };
  ctx.extensions = {
    list: async () =>
      ({
        extensions: [
          { extensionId: "pstdio.channel-slack", enabled: true, status: "loaded", instanceUpdatedAt: "now" },
        ],
      }) as never,
    install: async () => {},
  };
  ctx.commands.discover = async () =>
    [
      { extensionId: "pstdio.channel-slack", command: { extensionId: "pstdio.channel-slack", id: "description" } },
    ] as never;
  ctx.commands.execute = (async (_ref, input) => ({
    ok: true,
    status: "success",
    value: {
      account: "T123",
      appId: "send-only",
      features: [],
      workerId: "gateway",
      health: await state((input?.params as { request: { operation: string } }).request.operation),
    },
  })) as typeof ctx.commands.execute;
}

test.each([
  true,
  false,
])("restart after a lost gateway preserves permission only while installed (%s)", async (installed) => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  mockWorker(ctx, async (operation) => (operation === "start" ? "verified" : "offline"));
  if (!installed) ctx.extensions!.list = async () => ({ extensions: [] }) as never;
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe(installed ? "offline" : "provider_unavailable");
  await connectionCommands.reconcile.run(ctx, {});
  expect((await readConnection(storage)).value?.deliveryGeneration).toBe(installed ? 1 : 2);
});

test("re-enabling between workers fences pre-disable and legacy work without replacing the source", async () => {
  const { ctx, storage } = await setup({
    ...baseConnection,
    generation: 2,
    deliveryGeneration: 1,
    installation: "old",
    health: "queued",
  });
  ctx.source = "automation";
  mockWorker(ctx, async (operation) => (operation === "start" ? "verified" : "offline"));
  await connectionCommands.supervise.run(ctx, { generation: 2 });
  const current = (await readConnection(storage)).value!;
  expect(current).toMatchObject({ legacyRevoked: true, deliveryGeneration: 2, health: "offline" });
  expect(current.installation).not.toBe("old");
});

test("the supervisor keeps its gateway lease during slow work only while it owns the connection", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  const controller = new AbortController();
  Object.assign(ctx, { signal: controller.signal });
  let renewed = 0;
  mockWorker(ctx, async (operation) => {
    if (operation === "status") renewed = Date.now();
    return "verified";
  });
  const blocked = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const query = storage.records.readModels.select.bind(storage.records.readModels);
  storage.records.readModels.select = async (input) => {
    if (input.plan === "interrupted") {
      blocked.resolve();
      await resume.promise;
    }
    return query(input);
  };
  jest.useFakeTimers();
  const worker = connectionCommands.supervise.run(ctx, { generation: 1 });
  try {
    await blocked.promise;
    for (let elapsed = 0; elapsed < 60_000; elapsed += 15_000) {
      jest.advanceTimersByTime(15_000);
      expect(Date.now() - renewed).toBeLessThan(45_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    const current = await readConnection(storage);
    await writeConnection(storage, current.record, { ...current.value!, runId: "replacement" });
    const last = renewed;
    jest.advanceTimersByTime(30_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(renewed).toBe(last);
  } finally {
    controller.abort();
    resume.resolve();
    await worker;
    jest.useRealTimers();
  }
});

test.each([
  "start",
  "status",
  "deliveries",
  "notification",
  "starting",
  "workspace",
])("supervise reports offline before alerts expire when %s hangs", async (phase) => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  const blocked = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const stall = async () => {
    blocked.resolve();
    await resume.promise;
  };
  mockWorker(ctx, async (operation) => {
    if (operation === phase) await stall();
    return "verified";
  });
  if (phase === "workspace") {
    const getDefault = ctx.workspaces.getDefault;
    ctx.workspaces.getDefault = async () => {
      ctx.workspaces.getDefault = getDefault;
      await stall();
      return getDefault();
    };
  }
  if (phase === "notification" || phase === "starting") {
    ctx.events.emit = async () => {
      if ((await readConnection(storage)).value?.health === (phase === "starting" ? "starting" : "verified"))
        await stall();
      return [] as never;
    };
  }
  const query = storage.records.readModels.select.bind(storage.records.readModels);
  storage.records.readModels.select = async (input) => {
    if (phase === "deliveries" && input.plan === "queued") await stall();
    return query(input);
  };
  const controller = new AbortController();
  Object.assign(ctx, { signal: controller.signal });
  const logs: unknown[] = [];
  ctx.logger.info = (...args) => {
    logs.push(args);
  };
  ctx.logger.warn = ctx.logger.info;
  jest.useFakeTimers();
  const worker = connectionCommands.supervise.run(ctx, { generation: 1 });
  try {
    await blocked.promise;
    expect((await readConnection(storage)).value?.health).toBe(
      ["start", "starting", "workspace"].includes(phase) ? "starting" : "verified",
    );
    jest.advanceTimersByTime(6 * 60_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect((await readConnection(storage)).value).toMatchObject({ desired: true, health: "offline" });
    await worker;
    expect(JSON.stringify(logs)).toContain("stalled");
    expect(JSON.stringify(logs)).toContain(
      ["start", "starting", "workspace"].includes(phase) ? "starting" : "verified",
    );
    expect(JSON.stringify(logs)).toContain("offline");
    storage.records.readModels.select = query;
    await connectionCommands.reconcile.run(ctx, {});
    expect(runs).toHaveLength(1);
    expect((await readConnection(storage)).value).toMatchObject({ generation: 2, deliveryGeneration: 1 });
  } finally {
    controller.abort();
    resume.resolve();
    await worker;
    jest.useRealTimers();
  }
});

test.each([
  "deferred",
  "paged",
  "mixed",
  "slow",
  "claim",
  "restore",
  "authorization",
  "offline-error",
  "refused",
  "cleanup",
  "post",
])("a stalled routine alert preserves send certainty during %s", async (phase) => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued", inboundAppId: "A123" });
  ctx.source = "automation";
  mockWorker(ctx, async () => "verified");
  const alert = await stageRoutine(storage);
  const { id } = alert;
  if (phase === "mixed" || phase === "slow" || phase === "paged") {
    const count = { mixed: 2, slow: 19, paged: 24 }[phase];
    for (let index = 0; index < count; index++) {
      const age = phase === "mixed" ? (13 - index * 2) * 60_000 : 0;
      await stageDelivery(storage, { ...alert, id: `alert-${index}`, createdAt: alert.createdAt - age }, "other alert");
    }
  }
  const controller = new AbortController();
  Object.assign(ctx, { signal: controller.signal });
  const resume = Promise.withResolvers<void>();
  const commit = storage.records.commit.bind(storage.records);
  let interrupted = false;
  let restoring = true;
  storage.records.commit = async (input) => {
    const edit = input.edits[0];
    const value = edit && "replace" in edit ? edit.replace : undefined;
    const state = value?.status;
    const health = value?.health;
    if (!interrupted && phase === "offline-error" && health === "offline") {
      interrupted = true;
      throw new Error("offline update failed");
    }
    if (!interrupted && phase === "refused" && state === "queued") {
      interrupted = true;
      return { state: "refused", operationId: input.operationId, conflicts: [] };
    }
    if (((phase === "restore" && !interrupted) || (phase === "cleanup" && restoring)) && state === "queued") {
      interrupted = true;
      await resume.promise;
    }
    const result = await commit(input);
    if (!interrupted && phase === "claim" && state === "sending") {
      interrupted = true;
      await resume.promise;
    }
    return result;
  };
  let checks = 0;
  let posts = 0;
  const checkRoutine = async () => {
    checks++;
    if (phase === "slow") await new Promise((resolve) => setTimeout(resolve, 30_000));
    if (["deferred", "mixed", "slow", "paged"].includes(phase) || (phase === "restore" && checks === 2))
      throw new Error("routine unavailable");
    if (["authorization", "offline-error", "refused", "cleanup"].includes(phase) && checks === 2) await resume.promise;
  };
  let stops = 0;
  const execute = ctx.commands.execute;
  ctx.commands.execute = (async (ref, input) => {
    const operation = (input?.params as { request?: { operation: string } }).request?.operation;
    if (operation === "stop") stops++;
    if (operation === "post") {
      posts++;
      await resume.promise;
      return { ok: true, status: "success", value: { kind: "delivered", messageId: "1234567890.123456" } };
    }
    if (ref.id === "routines.show") {
      await checkRoutine();
      return {
        ok: true,
        status: "success",
        value: {
          id: "routine",
          agentId: "agent",
          enabled: true,
          agentEnabled: true,
          deviceId: baseConnection.deviceId,
          revision: "approved",
        },
      };
    }
    if (ref.id === "external-policy")
      return {
        ok: true,
        status: "success",
        value: { agentId: "agent", revision: "source:current", contractVersion: 1, enabled: true },
      };
    const result = await execute(ref, input);
    if (result.ok) Object.assign(result.value as object, { appId: "A123" });
    return result;
  }) as typeof ctx.commands.execute;
  jest.useFakeTimers();
  const worker = connectionCommands.supervise.run(ctx, { generation: 1 });
  try {
    // Let asynchronous record reads settle between heartbeats without extending the stall deadline.
    for (let elapsed = 0; elapsed < (phase === "slow" ? 1_500_000 : 390_000); elapsed += 1_000) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      jest.advanceTimersByTime(1_000);
    }
    expect(checks).toBeGreaterThanOrEqual(phase === "claim" ? 1 : 2);
    if (phase === "paged") expect(checks).toBeGreaterThanOrEqual(25);
    if (["claim", "restore", "offline-error", "refused", "cleanup"].includes(phase)) expect(interrupted).toBe(true);
    if (["deferred", "paged", "mixed", "slow"].includes(phase)) {
      expect(stops).toBe(0);
      expect(posts).toBe(0);
      expect((await readConnection(storage)).value?.health).toBe("verified");
      expect(await deliveryJournal(storage).read(id)).toMatchObject({
        status: "failed",
        error: "authorization_pending",
        retryAt: expect.any(Number),
        attempts: 0,
        receipt: null,
      });
      return;
    }
    expect(stops).toBe(1);
    expect((await readConnection(storage)).value?.health).toBe("offline");
    await worker;
    restoring = false;
    await connectionCommands.reconcile.run(ctx, {});
    const expected = phase === "post" ? { status: "uncertain", attempts: 1 } : { status: "queued", attempts: 0 };
    expect(await deliveryJournal(storage).read(id)).toMatchObject({ ...expected, receipt: null });
    resume.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(posts).toBe(phase === "post" ? 1 : 0);
    expect(await deliveryJournal(storage).read(id)).toMatchObject({ ...expected, receipt: null });
  } finally {
    controller.abort();
    resume.resolve();
    await worker;
    jest.useRealTimers();
  }
});

const pendingAlert = (id: string): Delivery => ({
  id,
  revision: 1,
  destination: "updates",
  target: { teamId: "T123", channelId: "C123", generation: 1 },
  grantId: "routine",
  status: "queued",
  attempts: 0,
  receipt: null,
  error: null,
  retryAt: null,
  createdAt: Date.now(),
});

test("shutdown restores a claim that commits after cleanup first reads the queue", async () => {
  const { ctx, storage } = await setup(baseConnection);
  const previous = pendingAlert("alert-late");
  await stageDelivery(storage, previous, "delayed");
  const monitor = monitorGateway(ctx, baseConnection, "gateway", "revision");
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const commit = storage.records.commit.bind(storage.records);
  storage.records.commit = async (input) => {
    entered.resolve();
    await resume.promise;
    return commit(input);
  };
  const write = monitor.journal.save(previous, {
    ...previous,
    status: "sending",
    workerId: "terminal",
    attempts: 1,
    revision: 2,
  });
  await entered.promise;
  monitor.close();
  const cleanup = monitor.restoreUnsent();
  await new Promise<void>((resolve) => setImmediate(resolve));
  resume.resolve();
  await Promise.all([cleanup, write]);
  expect(await monitor.journal.read(previous.id)).toMatchObject({ status: "queued", attempts: 0, revision: 3 });
});

test.each([
  "refused",
  "hanging",
])("a %s rollback leaves other deliveries and gateway replacement runnable", async (failure) => {
  const { ctx, storage, runs } = await setup(baseConnection);
  const journal = deliveryJournal(storage);
  const previous = pendingAlert("alert-a");
  for (const id of [previous.id, "alert-b"]) {
    await stageDelivery(
      storage,
      { ...previous, id, revision: 2, status: "sending", workerId: "terminal", attempts: 1 },
      "message",
    );
  }
  rememberUnsent("terminal", previous);
  const commit = storage.records.commit.bind(storage.records);
  const blocked = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  storage.records.commit = async (input) => {
    const edit = input.edits[0];
    if (edit && "replace" in edit && edit.replace.id === previous.id) {
      if (failure === "refused") return { state: "refused", operationId: input.operationId, conflicts: [] };
      blocked.resolve();
      await resume.promise;
    }
    return commit(input);
  };
  jest.useFakeTimers();
  const sweep = connectionCommands.reconcile.run(ctx, {});
  try {
    if (failure === "hanging") {
      await blocked.promise;
      jest.advanceTimersByTime(15_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
    } else await sweep;
    expect(runs).toHaveLength(1);
    await sweep;
    expect(await journal.read("alert-b")).toMatchObject({ status: "uncertain" });
    expect(await journal.read(previous.id)).toMatchObject({ status: "sending" });
    storage.records.commit = commit;
    await connectionCommands.reconcile.run(ctx, {});
    expect(await journal.read(previous.id)).toMatchObject({ status: "queued", attempts: 0 });
  } finally {
    resume.resolve();
    await sweep;
    jest.useRealTimers();
  }
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(await journal.read(previous.id)).toMatchObject({ status: "queued", attempts: 0, revision: 3 });
});

test("late provider discovery cannot enqueue a gateway after the startup deadline", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  const operations: string[] = [];
  mockWorker(ctx, async (operation) => {
    operations.push(operation);
    return "verified";
  });
  const blocked = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const discover = ctx.commands.discover;
  ctx.commands.discover = async (contract) => {
    ctx.commands.discover = discover;
    blocked.resolve();
    await resume.promise;
    return discover(contract);
  };
  jest.useFakeTimers();
  try {
    const work = connectionCommands.supervise.run(ctx, { generation: 1 });
    await blocked.promise;
    jest.advanceTimersByTime(60_000);
    await work;
    resume.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(operations).toEqual(["stop"]);
  } finally {
    resume.resolve();
    jest.useRealTimers();
  }
});

async function stageRoutine(storage: Awaited<ReturnType<typeof setup>>["storage"], age = 0) {
  await writeBinding(storage, {
    schema: 1,
    generation: 1,
    teamId: "T123",
    channelId: "C123",
    appId: "A123",
    enabled: true,
    workspaceId: baseConnection.workspaceId,
    senderIds: ["U123"],
    agentTarget: { agentId: "agent", revision: "source:current" },
  });
  const id = "alert-test";
  const alert: Delivery = {
    id,
    revision: 1,
    destination: "updates",
    target: { teamId: "T123", channelId: "C123", generation: 1 },
    grantId: "routine",
    grantRevision: "approved",
    sourceRevision: (await readBinding(storage, "C123")).record.revision,
    grantSubject: {
      kind: "automation",
      deviceId: baseConnection.deviceId,
      runId: "routine-run",
      commandRef: "pstdio.agents.command.run",
    },
    status: "queued",
    attempts: 0,
    receipt: null,
    error: null,
    retryAt: null,
    createdAt: Date.now() - age,
  };
  await stageDelivery(storage, alert, "synthetic alert");
  return alert;
}

test.each([
  "pending",
  "absent",
])("an upgrade with Slack %s resumes a queued routine once after sleep", async (state) => {
  const installation = JSON.stringify(["provider", "now"]);
  const { ctx, storage, runs } = await setup({
    ...baseConnection,
    installation,
    health: "queued",
    inboundAppId: "A123",
  });
  const alert = await stageRoutine(storage, 20 * 60_000);
  ctx.source = "automation";
  let loaded = false;
  const provider = { id: "provider", extensionId: "pstdio.channel-slack", enabled: true, instanceUpdatedAt: "now" };
  let posts = 0;
  mockWorker(ctx, async () => "verified");
  ctx.extensions!.list = async () =>
    ({
      extensions: !loaded && state === "absent" ? [] : [{ ...provider, status: loaded ? "loaded" : "pending" }],
    }) as never;
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  loaded = true;
  await connectionCommands.reconcile.run(ctx, {});
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
  expect((await readConnection(storage)).value).toMatchObject({ deliveryGeneration: 1, installation });
  const subject = ctx.invocation.authority!.subject!;
  if (subject.kind !== "automation") throw new Error("Missing worker");
  subject.runId = "slack:2";
  const execute = ctx.commands.execute;
  ctx.commands.execute = (async (ref, input) => {
    const operation = (input?.params as { request?: { operation: string } }).request?.operation;
    if (operation === "post") {
      posts++;
      return { ok: true, status: "success", value: { kind: "delivered", messageId: "1234567890.123456" } };
    }
    if (ref.id === "routines.show")
      return {
        ok: true,
        status: "success",
        value: {
          id: "routine",
          agentId: "agent",
          enabled: true,
          agentEnabled: true,
          deviceId: baseConnection.deviceId,
          revision: "approved",
        },
      };
    if (ref.id === "external-policy")
      return {
        ok: true,
        status: "success",
        value: { agentId: "agent", revision: "source:current", contractVersion: 1, enabled: true },
      };
    const result = await execute(ref, input);
    if (result.ok) Object.assign(result.value as object, { appId: "A123" });
    return result;
  }) as typeof ctx.commands.execute;
  const controller = new AbortController();
  Object.assign(ctx, { signal: controller.signal });
  jest.useFakeTimers();
  const work = connectionCommands.supervise.run(ctx, { generation: 2 });
  try {
    for (let elapsed = 0; elapsed < 20_000; elapsed += 500) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      jest.advanceTimersByTime(500);
    }
    expect((await readConnection(storage)).value?.health).toBe("verified");
    expect(await deliveryJournal(storage).read(alert.id)).toMatchObject({ status: "delivered", attempts: 1 });
    expect(posts).toBe(1);
  } finally {
    controller.abort();
    await work;
    jest.useRealTimers();
  }
});

test("a send-only worker resumes after its saved bot token becomes available", async () => {
  const { ctx, runs } = await setup({ ...baseConnection, health: "credential_unavailable" });
  ctx.process.run = async () => ({ exitCode: 0, stdout: '{"teamId":"T123"}', stderr: "" });
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
});

test("an inbound worker resumes only when restored credentials verify its saved workspace and app", async () => {
  const { ctx, runs, storage } = await setup({
    ...baseConnection,
    health: "credential_unavailable",
    inboundAppId: "A123",
  });
  for (const details of [{ teamId: "T123" }, { teamId: "T234", appId: "A123" }, { teamId: "T123", appId: "A234" }]) {
    ctx.process.run = async () => ({ exitCode: 0, stdout: JSON.stringify(details), stderr: "" });
    await connectionCommands.reconcile.run(ctx, {});
  }
  expect(runs).toEqual([]);
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123" }),
    stderr: "",
  });
  await connectionCommands.reconcile.run(ctx, {});
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual(["slack:2"]);
  expect((await readConnection(storage)).value).toMatchObject({ deliveryGeneration: 1, health: "queued" });
});

test("a deferred delivery absent from a complete scan no longer stalls the gateway", async () => {
  const running = { ...baseConnection, health: "verified" as const };
  const { ctx } = await setup(running);
  mockWorker(ctx, async () => "verified");
  jest.useFakeTimers();
  const monitor = monitorGateway(ctx, running, "gateway", JSON.stringify([null, "now"]));
  try {
    const alert = pendingAlert("alert-removed");
    await monitor.dispatched(alert.id, "queued", alert);
    monitor.scanned("queued");
    // Another writer removed the alert before the next scan.
    monitor.scanned("queued");
    for (let i = 0; i < 21; i++) {
      monitor.progress("wait");
      jest.advanceTimersByTime(15_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(monitor.signal.aborted).toBe(false);
    await stageDelivery(ctx.storage, alert, "reappeared");
    await monitor.dispatched(alert.id, "queued", alert);
    expect(await monitor.journal.read(alert.id)).toMatchObject({ status: "queued", error: null });
  } finally {
    monitor.close();
    jest.useRealTimers();
  }
});

test("an unrelated extension reload pauses checks without replacing the Slack worker", async () => {
  const running = { ...baseConnection, health: "verified" as const };
  const { ctx } = await setup(running);
  mockWorker(ctx, async () => "verified");
  const execute = ctx.commands.execute;
  let calls = 0;
  ctx.commands.execute = (async (...args) => {
    if (++calls === 1)
      return {
        ok: false,
        status: "rejected",
        code: "extension_runtime_generation_stale",
        reason: "reloading",
      } as never;
    return execute(...args);
  }) as typeof execute;
  const monitor = monitorGateway(ctx, running, "gateway", JSON.stringify([null, "now"]));
  try {
    expect(await monitor.active()).toBe(true);
    expect(calls).toBe(2);
    expect(monitor.signal.aborted).toBe(false);
    ctx.extensions!.list = async () => ({ extensions: [] }) as never;
    expect(await monitor.active()).toBe(false);
    expect(monitor.signal.aborted).toBe(true);
  } finally {
    monitor.close();
  }
});
