import { expect, test } from "bun:test";
import type { AutomationRun } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { channelCommands } from "./commands";
import { connectionCommands } from "./connection";
import type { Delivery } from "./delivery";
import { encodeGatewayFrame } from "./gateway-protocol";
import { inboxIndexes, readBinding, writeBinding } from "./inbound-store";
import { channelSettings } from "./settings";
import {
  type Connection,
  channelIndexes,
  deliveryJournal,
  readConnection,
  readDestination,
  stageDelivery,
  writeConnection,
} from "./store";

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
  const storage = createMemoryStorage({ indexes: [...channelIndexes, ...inboxIndexes] });
  if (value) await writeConnection(storage, (await readConnection(storage)).record, value);
  const local = value ?? baseConnection;
  const runs: string[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        getCapacity: async () => ({ deviceId: local.deviceId, deviceName: "Local", activeCount: 0, limit: 1 }),
        list: async () => [{ id: local.workspaceId, isDefault: true, rootPath: "/test", executionKind: "local" }],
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
  return { ctx, storage, runs };
};

const renderer = { rendererId: channelSettings.id };

test("choosing Slack saves the connection and optional channel and starts verification in one step", async () => {
  const { ctx, storage, runs } = await setup();
  const form = channelSettings.body;
  const initial = await form.query(ctx);
  expect(initial.credentialFields).toBeUndefined();
  const supported = await form.query(ctx, { renderer, supportsCredentialFields: true });
  expect(supported.credentialFields?.CHANNELS_SLACK_BOT_TOKEN).toBe("Slack bot token");
  expect(initial.groups).toMatchObject([{ title: "Slack", collapsible: true, defaultCollapsed: true }]);
  const values = { ...initial.values, teamId: " T123 ", channelId: " C123 " };
  await form.onApply(ctx, { renderer, values, validateOnly: true });
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toBeUndefined();
  await form.onApply(ctx, { renderer, values });
  expect(runs).toEqual(["slack:1"]);
  expect((await readConnection(storage)).value).toMatchObject({ teamId: "T123", desired: true });
  const active = await form.query(ctx, { renderer, supportsCredentialFields: true });
  await expect(
    form.onApply(ctx, { renderer, values: { ...active.values, enabled: false }, validateOnly: true }),
  ).rejects.toThrow("Clear the token fields");
  const saved = await readDestination(storage, "default");
  expect(saved.value).toMatchObject({ teamId: "T123", channelId: "C123" });
  await expect(form.onApply(ctx, { renderer, values })).rejects.toThrow("changed");
  const current = await form.query(ctx);
  expect(current.values).toMatchObject({ enabled: true, teamId: "T123", channelId: "C123" });
  await form.onApply(ctx, { renderer, values: { ...current.values, channelId: "C456" } });
  expect((await readDestination(storage, "default")).value?.audienceRevision).not.toBe(saved.value?.audienceRevision);
  expect(runs).toEqual(["slack:1"]);
});

test("older hosts explain how to supply missing credentials", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "credential_unavailable" });
  expect((await channelSettings.body.query(ctx)).groups?.[0]?.description).toContain("Extensions");
});

test("a verified bot connection explains when receiving Slack messages still needs setup", async () => {
  const { ctx } = await setup({ ...baseConnection, health: "verified" });
  expect((await channelSettings.body.query(ctx)).groups?.[0]?.description).toContain("Sending only");
});

test("Slack setup rejects an invalid channel before saving and accepts a workspace alone", async () => {
  const { ctx, storage, runs } = await setup();
  const form = channelSettings.body;
  const values = { ...(await form.query(ctx)).values, teamId: "T123" };
  await expect(form.onApply(ctx, { renderer, values: { ...values, channelId: "invalid" } })).rejects.toThrow(
    "channel ID",
  );
  expect((await readConnection(storage)).value).toBeUndefined();
  expect(runs).toEqual([]);
  await form.onApply(ctx, { renderer, values });
  expect(runs).toEqual(["slack:1"]);
  expect((await readDestination(storage, "default")).value).toBeUndefined();
  const current = await form.query(ctx);
  await form.onApply(ctx, { renderer, values: { ...current.values, channelId: "C234" } });
  expect((await readDestination(storage, "default")).value).toMatchObject({ teamId: "T123", channelId: "C234" });
  expect(runs).toEqual(["slack:1"]);
});

test("switching workspaces never reuses the previous app or default channel", async () => {
  const { ctx, storage } = await setup({
    ...baseConnection,
    inboundAppId: "A123",
    desired: false,
    health: "stopped",
    runId: null,
  });
  const form = channelSettings.body;
  await form.onApply(ctx, { renderer, values: { ...(await form.query(ctx)).values, channelId: "C123" } });
  const values = { ...(await form.query(ctx)).values, teamId: "T456" };
  await expect(form.onApply(ctx, { renderer, values })).rejects.toThrow("channel");
  await form.onApply(ctx, { renderer, values: { ...values, channelId: "" } });
  expect((await readConnection(storage)).value?.inboundAppId).toBeUndefined();
  expect((await form.query(ctx)).values).toMatchObject({ teamId: "T456", channelId: "" });
  expect((await readDestination(storage, "default")).value?.teamId).toBe("T123");
  await expect(
    form.onApply(ctx, {
      renderer,
      values: { ...(await form.query(ctx)).values, teamId: "T123" },
    }),
  ).rejects.toThrow("C123");
  await form.onApply(ctx, { renderer, values: { ...(await form.query(ctx)).values, channelId: "C456" } });
  expect((await readDestination(storage, "default")).value).toMatchObject({ teamId: "T456", channelId: "C456" });
});

test("adding the first destination cannot move a concurrently started connection to another workspace", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, desired: false, health: "stopped", runId: null });
  const form = channelSettings.body;
  const values = { ...(await form.query(ctx)).values, teamId: "T234", channelId: "C234" };
  const getCapacity = ctx.workspaces.getCapacity;
  ctx.workspaces.getCapacity = async () => {
    ctx.workspaces.getCapacity = getCapacity;
    await connectionCommands.start.run(ctx, {});
    return getCapacity();
  };
  await expect(form.onApply(ctx, { renderer, values })).rejects.toThrow("changed");
  expect((await readConnection(storage)).value).toMatchObject({ desired: true, teamId: "T123" });
  expect((await readDestination(storage, "default")).value).toBeUndefined();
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
  "workspace_unavailable",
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
  ctx.workspaces.list = async () => [];
  await connectionCommands.reconcile.run(ctx, {});
  expect(runs).toEqual([]);
  expect((await readConnection(storage)).value).toMatchObject({ generation: 1, health: "workspace_unavailable" });
});

test("the supervisor records an invalid assigned workspace before trying to start a gateway", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  ctx.workspaces.list = async () => [];
  ctx.process.spawn = () => {
    throw new Error("Cannot start a gateway without an assigned workspace");
  };
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe("workspace_unavailable");
});

test("a running gateway belongs to the supervisor invocation and reports offline after cleanup", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  const stopped = Promise.withResolvers<void>();
  const exit = { code: 0, signal: null };
  ctx.process.spawn = (input) => {
    expect(input.lifetime).toBe("call");
    return {
      id: "fake-gateway",
      started: Promise.resolve(),
      exited: Promise.resolve(exit),
      treeExited: stopped.promise,
      async *events() {
        yield {
          type: "stdout",
          data: encodeGatewayFrame({ version: 1, teamId: "T123", generation: 1, health: "verified" }),
        };
      },
      async kill() {
        expect((await readConnection(storage)).value?.health).toBe("verified");
        stopped.resolve();
      },
      write: async () => {},
      end: async () => {},
    };
  };
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe("offline");
});

test("a worker on another device cannot change the assigned connection", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  ctx.workspaces.getCapacity = async () => ({ deviceId: "other", deviceName: "Other", activeCount: 0, limit: 1 });
  ctx.process.spawn = () => {
    throw new Error("Cannot start the gateway on another device");
  };
  await connectionCommands.supervise.run(ctx, { generation: 1 });
  expect((await readConnection(storage)).value?.health).toBe("queued");
});

test.each([
  ["process_environment_unavailable", "credential_unavailable"],
  ["process_target_unavailable", "workspace_unavailable"],
] as const)("a %s start failure reports %s and stays paused", async (code, health) => {
  const { ctx, storage, runs } = await setup({ ...baseConnection, health: "queued" });
  ctx.source = "automation";
  const exit = { code: null, signal: null };
  ctx.process.spawn = () => ({
    id: "fake-gateway",
    started: Promise.reject(Object.assign(new Error("Fixture startup was refused."), { code })),
    exited: Promise.resolve(exit),
    treeExited: Promise.resolve(),
    events: async function* () {},
    kill: async () => {},
    write: async () => {},
    end: async () => {},
  });
  await connectionCommands.supervise.run(ctx, { generation: 1 });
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
  expect(group?.params[0]?.name).toBe(french["settings.channel"]);
  expect(form.credentialFields).toBeUndefined();
});

test("Slack settings distinguish verified connections from replies for the selected channel and installation", async () => {
  const { ctx, storage } = await setup({ ...baseConnection, inboundAppId: "A123", health: "verified" });
  const form = channelSettings.body;
  await form.onApply(ctx, { renderer, values: { ...(await form.query(ctx)).values, channelId: "C123" } });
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
  expect((await form.query(ctx)).groups?.[0]?.description).toContain("No target");
  await writeBinding(storage, binding);
  const group = (await form.query(ctx)).groups?.[0];
  expect(group?.description).toBe("Connected · C123 · Supervisor");
  expect(group?.params.map((p) => p.id)).toEqual(["respond", "allow", "enabled"]);
  await expect(
    form.onApply(ctx, { renderer, values: { ...(await form.query(ctx)).values, channelId: "C456" } }),
  ).rejects.toThrow("Choose Off");
  const revision = (await readDestination(storage, "default")).record.revision;
  await expect(
    channelCommands.configureDestination.run(ctx, { alias: "default", channelId: "C456", revision }),
  ).rejects.toThrow("Slack settings");
  expect((await readBinding(storage, "C123")).value?.enabled).toBe(true);
});

test("editing a named destination in Settings rejects an obsolete audience", async () => {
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
  const values = { ...(await form.query(ctx, query)).values, channelId: "https://team.slack.com/archives/C123" };
  let calls = 0;
  ctx.process.run = async (input) => {
    calls++;
    expect(input.envFromHost).toEqual(["CHANNELS_SLACK_BOT_TOKEN", "CHANNELS_SLACK_APP_TOKEN"]);
    expect(input.command.at(-1)).toBe("C123");
    return {
      exitCode: 0,
      stdout: JSON.stringify({ teamId: "T123", appId: "A123", teamName: "Example", channelName: "alerts" }),
      stderr: "",
    };
  };
  await form.onApply(ctx, { renderer, values, validateOnly: true });
  expect(calls).toBe(0);
  await expect(
    form.onApply(ctx, { renderer, values: { ...values, channelId: "https://app.slack.com/client/T999/C123" } }),
  ).rejects.toThrow("different Slack workspaces");
  expect((await readConnection(storage)).value).toBeUndefined();
  await form.onApply(ctx, { renderer, values });
  expect((await readConnection(storage)).value).toMatchObject({ teamId: "T123", inboundAppId: "A123", desired: true });
  const connected = await form.query(ctx, query);
  expect(connected.credentialFields).toBeUndefined();
  expect(connected.groups?.[0]?.description).toContain("Example · #alerts");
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
