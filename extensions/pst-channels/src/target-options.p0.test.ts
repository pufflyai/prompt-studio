import { expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { inboundCommands } from "./bindings";
import { channelsStorage } from "./channels-storage.fixture";
import { channelCommands } from "./commands";
import { connectionCommands } from "./connection";
import { allowsInbound, readBinding } from "./inbound-store";
import { channelSettings } from "./settings";
import { readConnection, readDestination, save, writeConnection, writeDestination } from "./store";
import { removeSource, saveSource, sourceInput, targetOptions } from "./target-options";

const setup = async (connectionDevice: string | null = "device") => {
  const storage = channelsStorage();
  const base = makeCommandContext({ storage, params: {} });
  const connection = {
    schema: 1 as const,
    teamId: "T123",
    inboundAppId: "A123",
    workspaceId: "workspace",
    desired: true,
    generation: 1,
    health: "verified" as const,
    runId: "run",
  };
  if (connectionDevice)
    await writeConnection(storage, (await readConnection(storage)).record, {
      ...connection,
      deviceId: connectionDevice,
    });
  await writeDestination(storage, (await readDestination(storage, "default")).record, {
    schema: 1,
    alias: "default",
    teamId: "T123",
    channelId: "C123",
  });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project",
      automation: {
        get: async (id) => ({
          id,
          projectId: "project",
          commandId: "pstdio.channels.command.supervise",
          status: "running",
          createdAt: new Date().toISOString(),
          startedAt: null,
          finishedAt: null,
          result: null,
          error: null,
        }),
      },
      invocation: {
        ...base.invocation,
        authority: {
          version: 1,
          deviceId: "device",
          projectId: "project",
          subject: { kind: "human", principalId: "owner" },
        },
      },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      sessions: {
        ...base.sessions,
        submissions: { ...base.sessions.submissions },
        query: async () => ({
          items: [
            { id: "saved", workspaceId: "workspace", title: "Existing", agent: "codex" },
            { id: "other", workspaceId: "different", title: "Other", agent: "codex" },
          ] as never,
          nextCursor: null,
        }),
      },
      extensions: {
        list: async () =>
          ({
            extensions: [
              { extensionId: "pstdio.harness-codex", enabled: true, status: "loaded" },
              { extensionId: "pstdio.agents", enabled: false, status: "disabled" },
            ],
          }) as never,
        install: async () => {},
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
  return { ctx, storage };
};

const harness = {
  harnessId: "pstdio.harness-codex.harness.codex",
  model: "selected-model",
  params: { effort: "high" },
};
const action = async (ctx: Awaited<ReturnType<typeof setup>>["ctx"], id = "add-source", channel?: string) => {
  const result = await channelSettings.body.query(ctx);
  const item = result.actionBindings?.find((a) => a.id === id && (!channel || a.groupId === channel));
  if (!item) throw new Error(`Missing source action ${id}`);
  return item.params as {
    snapshot: string;
    channel: string;
    target: string;
    allow?: string;
    respond: string;
    harness?: typeof harness;
  };
};

test("adding a source distinguishes missing Slack setup from a connection on another device", async () => {
  const add = async (device: string | null) => {
    const { ctx } = await setup(device);
    return saveSource.run(ctx, {
      snapshot: "stale",
      channel: "C123",
      target: "new",
      harness,
      respond: "mentions",
    });
  };
  await expect(add(null)).rejects.toThrow("Connect Slack before adding a source.");
  await expect(add("other")).rejects.toMatchObject({
    code: "access_denied",
    message: "Open this project on the device where you connected Slack.",
  });
});

test("losing the Slack connection blocks an open Add source form and direct binding creation", async () => {
  const { ctx, storage } = await setup();
  const draft = { ...(await action(ctx)), channel: "C123", target: "new", harness, respond: "mentions" };
  const { value } = await readConnection(storage);
  for (const change of [{ health: "offline" as const }, { desired: false }, { runId: null }]) {
    const { record } = await readConnection(storage);
    await writeConnection(storage, record, { ...value!, ...change });
    await expect(saveSource.run(ctx, draft)).rejects.toThrow("Connect Slack before adding a source.");
    await expect(
      inboundCommands.configureBinding.run(ctx, {
        channelId: "C123",
        senderIds: "U123",
        harnessId: harness.harnessId,
      }),
    ).rejects.toThrow("Connect Slack before adding a source.");
    expect((await channelSettings.body.query(ctx)).actionBindings.map((item) => item.id)).not.toContain("add-source");
    expect((await readBinding(storage, "C123")).value).toBeUndefined();
  }
});

test("a missing gateway blocks additions even if its last reported health was verified", async () => {
  const { ctx } = await setup();
  const draft = { ...(await action(ctx)), channel: "C123", target: "new", harness, respond: "mentions" };
  ctx.automation.get = async () => undefined;
  expect(await connectionCommands.status.run(ctx, {})).toMatchObject({ health: "offline" });
  expect((await channelSettings.body.query(ctx)).actionBindings.map((item) => item.id)).not.toContain("add-source");
  await expect(saveSource.run(ctx, draft)).rejects.toThrow("Connect Slack before adding a source.");
});

test("a disconnect during target validation prevents adding the source", async () => {
  const { ctx, storage } = await setup();
  const draft = { ...(await action(ctx)), channel: "C456", target: "session/saved", respond: "mentions" };
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123", channelName: "second" }),
    stderr: "",
  });
  ctx.sessions.get = async () => {
    const { record, value } = await readConnection(storage);
    await writeConnection(storage, record, { ...value!, desired: false });
    return { id: "saved", workspaceId: "workspace", agent: "codex" } as never;
  };
  await expect(saveSource.run(ctx, draft)).rejects.toThrow("Slack changed");
  expect((await readBinding(storage, "C456")).value).toBeUndefined();
  expect((await readDestination(storage, "slack-c456")).value).toBeUndefined();
});

test("stopping Slack as a source is committed cannot leave a binding or destination", async () => {
  const { ctx, storage } = await setup();
  const draft = { ...(await action(ctx)), channel: "C456", target: "new", harness, respond: "mentions" };
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123", channelName: "second" }),
    stderr: "",
  });
  const commit = storage.records.commit.bind(storage.records);
  storage.records.commit = async (group) => {
    if (group.edits.some((edit) => edit.id === projectRecordId(storage.records.projectId, "binding/C456"))) {
      const { record, value } = await readConnection(storage);
      await writeConnection(storage, record, { ...value!, desired: false });
    }
    return commit(group);
  };
  await expect(saveSource.run(ctx, draft)).rejects.toThrow();
  expect((await readConnection(storage)).value?.desired).toBe(false);
  expect((await readBinding(storage, "C456")).value).toBeUndefined();
  expect((await readDestination(storage, "slack-c456")).value).toBeUndefined();
});

test("one Slack connection has independent sources with one target each, including harness options", async () => {
  const { ctx, storage } = await setup();
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123", channelName: "second" }),
    stderr: "",
  });
  const defaultResponse = sourceInput.respond.defaultValue;
  expect(defaultResponse).toBe("threads");
  const first = {
    ...(await action(ctx)),
    channel: "https://app.slack.com/client/T123/C123",
    target: "new",
    harness,
    allow: "https://app.slack.com/team/U123",
    respond: defaultResponse!,
  };
  await saveSource.run(ctx, first);
  const second = { ...(await action(ctx)), channel: "C456", target: "new", harness, respond: "mentions" };
  await saveSource.run(ctx, second);
  expect(await connectionCommands.status.run(ctx, {})).toMatchObject({
    defaultReplies: "bound",
    supervisorAlerts: "off",
  });
  const destinations = await storage.records.query({ kind: "destinations", limit: 10 });
  expect(destinations.rows.map((r) => r.value.channelId).sort()).toEqual(["C123", "C456"]);
  const a = (await readBinding(storage, "C123")).value;
  const b = (await readBinding(storage, "C456")).value;
  expect(a?.harness).toEqual(harness);
  expect(a?.mentionsOnly).toBeFalsy();
  expect(b?.mentionsOnly).toBe(true);
  const event = { teamId: "T123", appId: "A123", channelId: "C456", senderId: "U789" };
  expect(allowsInbound(a, { ...event, channelId: "C123" })).toBe(false);
  expect(allowsInbound(b, event)).toBe(true);
  expect(allowsInbound(b, { ...event, teamId: "T999" })).toBe(false);
  expect(allowsInbound({ ...b!, allowEveryone: false }, event)).toBe(false);
  const form = await channelSettings.body.query(ctx);
  expect(form.groups?.map((g) => g.id)).toEqual(["connection", "connect", "sources", "C123", "C456"]);
  expect(form.actionBindings.find((a) => a.id === "add-source")?.groupId).toBe("sources");
  expect(form.groups?.slice(2)).toMatchObject([
    { id: "sources", params: [] },
    { id: "C123", collapsible: true, defaultCollapsed: true, params: [] },
    { id: "C456", collapsible: true, defaultCollapsed: true, params: [] },
  ]);
  const edit = await action(ctx, "edit-source", "C123");
  expect(edit).toMatchObject({ allow: "U123", respond: "threads", harness });
  await expect(saveSource.run(ctx, first)).rejects.toThrow("already");
  await saveSource.run(ctx, { ...edit, allow: "U456" });
  await expect(saveSource.run(ctx, edit)).rejects.toThrow("changed");
  const alias = await readDestination(storage, "slack-c456");
  await writeDestination(storage, alias.record, { ...alias.value!, channelId: "C789", channelName: "changed" });
  const changed = await readDestination(storage, "slack-c456");
  await saveSource.run(ctx, { ...(await action(ctx, "edit-source", "C456")), allow: "U777" });
  expect((await readBinding(storage, "C456")).value?.mentionsOnly).toBe(true);
  expect((await readDestination(storage, "slack-c456")).value).toEqual(changed.value);
  const audiences = await storage.records.query({ kind: "destinations", limit: 10 });
  expect(audiences.rows.map((r) => r.value.channelId).sort()).toEqual(["C123", "C456", "C789"]);
  const secondSource = (await readBinding(storage, "C456")).value;
  expect(secondSource?.senderIds).toEqual(["U777"]);
  const remove = await action(ctx, "remove-source", "C123");
  await removeSource.run(ctx, remove);
  expect(await connectionCommands.status.run(ctx, {})).toMatchObject({
    defaultReplies: "needs_binding",
    supervisorAlerts: "off",
  });
  const updated = await channelSettings.body.query(ctx);
  expect(updated.groups?.map((g) => g.id)).toEqual(["connection", "connect", "sources", "C456"]);
  expect((await readBinding(storage, "C456")).value).toEqual(secondSource);
  expect((await readBinding(storage, "C123")).value?.enabled).toBe(false);
  await expect(removeSource.run(ctx, remove)).rejects.toThrow("changed");
});

test("only eligible targets are listed and changing the target replaces its configuration", async () => {
  const { ctx, storage } = await setup();
  const query = ctx.sessions.query;
  ctx.sessions.query = async (input) => (input?.cursor ? query(input) : { items: [], nextCursor: "page-2" });
  const choices = await targetOptions.run(ctx, {});
  expect(choices.some((c) => c.id === "session/saved")).toBe(true);
  expect(choices.map((c) => c.label).join(" ")).toContain("New session");
  expect(choices.map((c) => c.label).join(" ")).not.toMatch(/Other|Supervisor/);
  const input = { ...(await action(ctx)), channel: "C123", target: "new", respond: "mentions" };
  await expect(saveSource.run(ctx, input)).rejects.toThrow("model");
  await expect(
    saveSource.run(ctx, { ...input, harness, channel: "https://app.slack.com/client/T999/C123" }),
  ).rejects.toThrow("workspace");
  await expect(
    saveSource.run(ctx, { ...input, harness, allow: "https://slack.com.example.org/team/U123" }),
  ).rejects.toThrow("member IDs");
  await saveSource.run(ctx, { ...input, harness, allow: "U123" });
  const edit = await action(ctx, "edit-source", "C123");
  ctx.sessions.get = async () => ({ id: "saved", workspaceId: "workspace", agent: "codex" }) as never;
  await saveSource.run(ctx, { ...edit, target: choices.find((c) => c.label.includes("Existing"))!.id });
  ctx.sessions.query = async () => ({ items: [], nextCursor: null });
  await saveSource.run(ctx, { ...(await action(ctx, "edit-source", "C123")), respond: "threads" });
  const next = (await readBinding(storage, "C123")).value;
  expect(next?.sessionId).toBe("saved");
  expect(next?.harness).toBeUndefined();
  expect(next?.senderIds).toEqual(["U123"]);
  const available = await ctx.extensions!.list();
  available.extensions[1]!.enabled = true;
  available.extensions[1]!.status = "loaded";
  ctx.extensions!.list = async () => available;
  let enabled = false;
  ctx.commands.execute = (async (ref) => ({
    ok: true,
    status: "success",
    value:
      ref.id === "external-policy"
        ? { contractVersion: 1, revision: "source:current", agentId: "project-agent" }
        : { items: [{ enabled, id: "project-agent" }] },
  })) as typeof ctx.commands.execute;
  expect((await targetOptions.run(ctx, {})).some((c) => c.label === "Supervisor")).toBe(false);
  enabled = true;
  expect((await targetOptions.run(ctx, {})).some((c) => c.label === "Supervisor")).toBe(true);
  await saveSource.run(ctx, { ...(await action(ctx, "edit-source", "C123")), target: "supervisor/project-agent" });
  expect((await readBinding(storage, "C123")).value?.agentTarget).toEqual({
    agentId: "project-agent",
    revision: "source:current",
  });
  expect(await connectionCommands.status.run(ctx, {})).toMatchObject({ supervisorAlerts: "active" });
});

test("a failed source save leaves no writable destination and removing a source stops automatic sends", async () => {
  const { ctx, storage } = await setup();
  const current = await readConnection(storage);
  ctx.process.run = async () => {
    await writeConnection(storage, current.record, { ...current.value!, generation: 2 });
    return {
      exitCode: 0,
      stdout: JSON.stringify({ teamId: "T123", appId: "A123", channelName: "second" }),
      stderr: "",
    };
  };
  const input = async () => ({ ...(await action(ctx)), channel: "C456", target: "new", harness, respond: "mentions" });
  await expect(saveSource.run(ctx, await input())).rejects.toThrow("Slack changed");
  expect((await readDestination(storage, "slack-c456")).value).toBeUndefined();
  expect((await readBinding(storage, "C456")).value).toBeUndefined();
  ctx.process.run = async () => ({
    exitCode: 0,
    stdout: JSON.stringify({ teamId: "T123", appId: "A123", channelName: "second" }),
    stderr: "",
  });
  await saveSource.run(ctx, await input());
  const send = () => channelCommands.send.run(ctx, { channel: "#second", message: "test" });
  expect((await send()).target.channelId).toBe("C456");
  await removeSource.run(ctx, await action(ctx, "remove-source", "C456"));
  await expect(send()).rejects.toMatchObject({ code: "access_denied" });
});

test("an older automatic destination from a rejected save requires an active source", async () => {
  const { ctx, storage } = await setup();
  const saved = await readDestination(storage, "default");
  await save(storage, saved.record, {
    schema: 1,
    alias: "default",
    teamId: "T123",
    channelId: "C123",
    audienceRevision: "legacy",
  });
  const send = () => channelCommands.send.run(ctx, { message: "test" });
  await expect(send()).rejects.toMatchObject({ code: "access_denied" });
  await saveSource.run(ctx, { ...(await action(ctx)), channel: "C123", target: "new", harness, respond: "mentions" });
  expect((await send()).target.channelId).toBe("C123");
  await removeSource.run(ctx, await action(ctx, "remove-source", "C123"));
  await expect(send()).rejects.toMatchObject({ code: "access_denied" });
});
