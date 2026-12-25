import { expect, jest, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { admitAuthorizedDelivery, deliveryAllowed, requireDeliverySubject } from "./authorization";
import { channelCommands } from "./commands";
import { dispatchDelivery } from "./delivery";
import { monitorGateway } from "./gateway-monitor";
import {
  acceptInbound,
  inboundId,
  inboxIndexes,
  readBinding,
  readInbound,
  writeBinding,
  writeInbound,
} from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import { outboundWorker } from "./outbound";
import { status } from "./setup-status";
import {
  channelIndexes,
  deliveryJournal,
  listDeliveries,
  readConnection,
  readDelivery,
  readDestination,
  reconcileInterruptedDeliveries,
  save,
  writeConnection,
  writeDestination,
} from "./store";
import { maxRequestPromptLength, readFinal } from "./thread-reply";

const subject = {
  kind: "session-request" as const,
  sessionId: "session-a",
  requestId: "request-a",
  deviceId: "device-a",
};
const encoded = { version: 1 as const, projectId: "project-a", deviceId: "device-a", subject };
const owner = { ...encoded, subject: { kind: "human" as const, principalId: "owner-a" } };
const setup = async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  const { record } = await readConnection(storage);
  await writeConnection(storage, record, {
    schema: 1,
    generation: 1,
    teamId: "T123",
    deviceId: encoded.deviceId,
    workspaceId: "workspace-a",
    desired: true,
    health: "verified",
    runId: "run-a",
  });
  const destination = await readDestination(storage, "daily");
  await writeDestination(storage, destination.record, { schema: 1, alias: "daily", teamId: "T123", channelId: "C123" });
  const admit = (override: Partial<Parameters<typeof admitAuthorizedDelivery>[2]> = {}, authority = encoded) =>
    admitAuthorizedDelivery(storage, authority, {
      destination: "daily",
      key: "key-a",
      text: "original text",
      ...override,
    });
  return { storage, admit };
};

test("a saved destination accepts verified tasks without a grant and scopes delivery keys to the caller", async () => {
  const { storage, admit } = await setup();
  const receipts = await Promise.all([admit(), admit()]);
  expect(receipts[0]).toEqual(receipts[1]);
  expect((await listDeliveries(storage)).records).toHaveLength(1);
  await expect(admit({ text: "different payload" })).rejects.toThrow("delivery key");
  const other = { ...encoded, subject: { ...subject, requestId: "other" } };
  expect((await admit({}, other)).id).not.toBe(receipts[0].id);
  await expect(requireDeliverySubject(storage, receipts[0], other)).rejects.toMatchObject({ code: "access_denied" });
  await expect(admit({ destination: "missing" })).rejects.toMatchObject({ code: "access_denied" });
  await expect(admit({}, { ...encoded, deviceId: "different" })).rejects.toMatchObject({ code: "access_denied" });
  expect(await deliveryAllowed(storage, receipts[0], "other-project", owner.deviceId)).toBe(false);
  expect(await deliveryAllowed(storage, receipts[0], owner.projectId, "other-device")).toBe(false);
});

test("verified tasks can send and test without setup but cannot add their own destinations", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: owner.projectId,
      invocation: { authority: encoded },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
    },
  });
  await expect(channelCommands.createDestination.run(ctx, { alias: "new", channelId: "C456" })).rejects.toMatchObject({
    code: "access_denied",
  });
  const input = { destination: "daily", message: "hello" };
  expect(await channelCommands.send.run(ctx, input)).toEqual(await channelCommands.send.run(ctx, input));
  expect(await channelCommands.testDestination.run(ctx, { destination: "daily" })).toMatchObject({ status: "queued" });
});

test("owner tests start fresh unless the owner supplies a delivery key", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: owner.projectId,
      invocation: { authority: owner },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
    },
  });
  const send = (key?: string) => channelCommands.ownerTestDestination.run(ctx, { destination: "daily", key });
  expect((await send()).id).not.toBe((await send()).id);
  expect((await send("retry")).id).toBe((await send("retry")).id);
});

test("an alias edit cannot redirect a queued delivery, including when the alias changes back", async () => {
  const { storage, admit } = await setup();
  const pending = await admit();
  const previous = await readDestination(storage, "daily");
  await writeDestination(storage, previous.record, { ...previous.value!, channelId: "C999" });
  const edited = await readDestination(storage, "daily");
  await writeDestination(storage, edited.record, previous.value!);
  expect(await deliveryAllowed(storage, pending, "project-a", owner.deviceId)).toBe(false);
});

test("the owning local worker consumes authorized deliveries and a foreign device cannot read a file for a send", async () => {
  const { storage, admit } = await setup();
  const controller = new AbortController();
  const readFile = () => {
    throw new Error("Untrusted file must remain unread");
  };
  await expect(
    admit({ text: readFile }, { ...encoded, subject: { ...subject, deviceId: "wrong" } }),
  ).rejects.toMatchObject({ code: "access_denied" });
  const pending = await admit();
  const { value: connection } = await readConnection(storage);
  if (!connection) throw new Error("Missing test connection");
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project-a",
      account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
      events: {
        emit: async () => {
          controller.abort();
          return { errors: [], delivered: 0 };
        },
      },
    },
  });
  let calls = 0;
  await outboundWorker(
    ctx,
    connection,
    {
      async post({ target, text }) {
        calls++;
        expect(target).toEqual(pending.target);
        expect(text).toBe("original text");
        return { kind: "delivered", messageId: "1710000000.123456" };
      },
    },
    controller.signal,
  );
  expect(calls).toBe(1);
  expect(await deliveryJournal(storage).read(pending.id)).toMatchObject({
    status: "delivered",
    workerId: "run-a",
    receipt: "1710000000.123456",
  });
});

test("an idle worker backs off and wakes at once when a delivery is queued", async () => {
  const { storage, admit } = await setup();
  const { value: connection } = await readConnection(storage);
  if (!connection) throw new Error("Missing test connection");
  const controller = new AbortController();
  const query = storage.records.query.bind(storage.records);
  let passes = 0;
  storage.records.query = async (input) => {
    if (JSON.stringify(input.where).includes('"queued"')) passes++;
    return query(input);
  };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project-a",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      events: {
        emit: async () => {
          controller.abort();
          return { errors: [], delivered: 0 };
        },
      },
    },
  });
  let postedAt = 0;
  const worker = outboundWorker(
    ctx,
    connection,
    {
      async post() {
        postedAt = performance.now();
        return { kind: "delivered", messageId: "1710000000.123456" };
      },
    },
    controller.signal,
  );
  const timeout = setTimeout(() => controller.abort(), 5000);
  // Polling every half second would make four passes by now; backing off makes two (0 s and 1 s).
  await Bun.sleep(1700);
  expect(passes).toBe(2);
  // The next poll is not due until 3 s. Queuing a delivery wakes the worker instead.
  const queuedAt = performance.now();
  await admit();
  await worker;
  clearTimeout(timeout);
  expect(postedAt).toBeGreaterThan(0);
  expect(postedAt - queuedAt).toBeLessThan(500);
});

test("the owning worker keeps running when a delivered status fails to save, and recovers it as uncertain", async () => {
  const { storage, admit } = await setup();
  const controller = new AbortController();
  const pending = await admit();
  const { value: connection } = await readConnection(storage);
  if (!connection) throw new Error("Missing test connection");
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  let failSave = true;
  storage.records.commitIfCurrent = async (input) => {
    const delivered = input.edits.some(
      (edit) => "replace" in edit && (edit.replace as { status?: string } | undefined)?.status === "delivered",
    );
    if (failSave && delivered) {
      failSave = false;
      throw new Error("storage unavailable");
    }
    return commit(input);
  };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project-a",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      events: {
        emit: async () => {
          if ((await deliveryJournal(storage).read(pending.id))?.status === "uncertain") controller.abort();
          return { errors: [], delivered: 0 };
        },
      },
    },
  });
  const timeout = setTimeout(() => controller.abort(), 5000);
  let calls = 0;
  await outboundWorker(
    ctx,
    connection,
    {
      async post() {
        calls++;
        return { kind: "delivered", messageId: "1710000000.123456" };
      },
    },
    controller.signal,
  );
  clearTimeout(timeout);
  expect(calls).toBe(1);
  expect(await deliveryJournal(storage).read(pending.id)).toMatchObject({
    status: "uncertain",
    error: "delivery_uncertain",
    workerId: "run-a",
  });
});

test("one pass recovers every interrupted delivery of the worker, past the first page", async () => {
  const storage = createMemoryStorage({ indexes: channelIndexes });
  const journal = deliveryJournal(storage);
  const ids = Array.from({ length: 51 }, (_, index) => `delivery-${index}`);
  for (const [index, id] of ids.entries()) {
    const { record } = await readDelivery(storage, id);
    await save(storage, record, {
      schema: 1,
      id,
      revision: 1,
      destination: "daily",
      target: { teamId: "T123", channelId: "C123", generation: 1 },
      grantId: "grant-a",
      workerId: index === 50 ? "run-b" : "run-a",
      status: "sending",
      attempts: 1,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: index,
    });
  }
  expect(await reconcileInterruptedDeliveries(storage, async (workerId) => workerId !== "run-a")).toBe(true);
  const statuses = await Promise.all(ids.map(async (id) => (await journal.read(id))?.status));
  expect(statuses).toEqual([...ids.slice(0, 50).map(() => "uncertain" as const), "sending"]);
});

async function alertFixture(routine = true) {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    projectId: owner.projectId,
    params: {},
    overrides: {
      account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
    },
  });
  const provider = "pstdio.channel-slack";
  ctx.extensions = {
    list: async () =>
      ({ extensions: [{ extensionId: provider, enabled: true, status: "loaded", instanceUpdatedAt: "now" }] }) as never,
    install: async () => {},
  };
  ctx.commands.discover = async () => [{ extensionId: provider, command: { extensionId: provider } }] as never;
  let revision = "approved";
  let profile = "source:current";
  let enabled = true;
  function lookup(id: string) {
    if (id === "posting-run" && !routine) return { agentId: "project-agent", runId: "manual" };
    if (id === "posting-run")
      return {
        agentId: "project-agent",
        runId: "current",
        routineId: "routine",
        routineRevision: revision,
        occurrenceId: "a".repeat(64),
      };
    if (id === "external-policy") return { agentId: "project-agent", revision: profile, contractVersion: 1, enabled };
    return {
      id: "routine",
      agentId: "project-agent",
      revision,
      deviceId: owner.deviceId,
      enabled: true,
      agentEnabled: true,
    };
  }
  ctx.commands.execute = (async (ref) => ({
    ok: true,
    status: "success",
    value: lookup(ref.id),
  })) as typeof ctx.commands.execute;
  const commands = await import("./post");
  const input = {
    occurrenceId: "a".repeat(64),
    routineId: "routine",
    routineRevision: "approved",
    message: "Release blocked. Approve the rollback?",
  };
  const worker = encoded;
  const automated = { ...ctx, invocation: { ...ctx.invocation, authority: worker } };
  const human = { ...ctx, invocation: { ...ctx.invocation, authority: owner } };
  return {
    ctx,
    commands,
    automated,
    human,
    input,
    storage,
    setEnabled: (value: boolean) => {
      enabled = value;
    },
    changeProfile: (value: string) => {
      profile = value;
    },
    changeRevision: (value: string) => {
      revision = value;
    },
  };
}

const source = {
  schema: 1 as const,
  generation: 1,
  teamId: "T123",
  channelId: "C123",
  appId: "A123",
  enabled: true,
  workspaceId: "workspace-a",
  senderIds: ["U123"],
  agentTarget: { agentId: "project-agent", revision: "source:current" },
};

test("Supervisor alerts follow the only matching source or default, and fence queued posts after changes", async () => {
  const { storage, commands, ctx, automated, human, input, changeRevision, changeProfile, setEnabled } =
    await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  const send = () => commands.enqueuePost(automated, input);
  await expect(commands.post.run(human, input)).rejects.toThrow();
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, { ...source, agentTarget: { ...source.agentTarget, agentId: "other" } });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, { ...source, agentTarget: { ...source.agentTarget, revision: "legacy" } });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, source);
  await writeConnection(storage, (await readConnection(storage)).record, {
    ...connection.value!,
    inboundAppId: "A123",
    threads: false,
  });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeConnection(storage, (await readConnection(storage)).record, {
    ...connection.value!,
    inboundAppId: "A123",
  });
  await writeBinding(storage, { ...source, channelId: "C456" });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeDestination(storage, (await readDestination(storage, "default")).record, {
    schema: 1,
    alias: "default",
    channelId: "C123",
    teamId: "T123",
  });
  await expect(commands.enqueuePost(automated, { ...input, target: "leadership" })).rejects.toMatchObject({
    code: "target_not_allowed",
  });
  const result = await send();
  expect(result.status).toBe("queued");
  await send();
  expect((await listDeliveries(storage)).records).toHaveLength(1);
  const queued = (await deliveryJournal(storage).read(result.id))!;
  expect(queued.target.channelId).toBe("C123");
  expect(await commands.postAllowed(ctx, queued)).toBe(true);
  const dispatched = await dispatchDelivery({
    id: queued.id,
    journal: deliveryJournal(storage),
    loadText: async () => "project alert",
    authorize: (delivery) => commands.postAllowed(ctx, delivery),
    transport: {
      post: async ({ authorize }) =>
        (await authorize?.()) ? { kind: "delivered", messageId: "1234567890.123456" } : { kind: "accessDenied" },
    },
  });
  expect(dispatched?.status).toBe("delivered");
  setEnabled(false);
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "paused" });
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
  setEnabled(true);
  changeProfile("source:recreated");
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "stale" });
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  changeProfile("source:current");
  changeRevision("new");
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
  changeRevision("approved");
  await writeBinding(storage, {
    ...source,
    enabled: false,
    generation: 2,
    pendingRetirement: { previous: source, enableAfterRetirement: true },
  });
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "pending" });
  await expect(send()).rejects.toThrow();
  await writeBinding(storage, { ...source, generation: 2 });
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
  await writeBinding(storage, { ...source, generation: 3, enabled: false });
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
});
const supervisorReply = {
  teamId: "T123",
  channelId: "C123",
  appId: "A123",
  senderId: "U123",
  botUserId: "U222",
  eventId: "Ev123",
  threadTs: "1710000000.000001",
  messageTs: "1710000001.000001",
  kind: "message" as const,
  text: "Yes, prioritize it.",
};

test("unmentioned answers to a manual Supervisor post require its confirmed root and current source", async () => {
  const { commands, automated, storage } = await alertFixture(false);
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  await writeBinding(storage, source);
  const result = await commands.enqueuePost(automated, { message: "Prioritize this?" });
  const queued = await deliveryJournal(storage).read(result.id);
  const followup = supervisorReply;
  expect(await acceptInbound(storage, followup)).toBe("ignored");
  await deliveryJournal(storage).save(queued!, {
    ...queued!,
    status: "delivered",
    receipt: followup.threadTs,
    revision: 2,
  });
  expect(await acceptInbound(storage, { ...followup, senderId: "U456" })).toBe("ignored");
  expect(await acceptInbound(storage, followup)).toBe("persisted");
  expect((await readInbound(storage, inboundId(followup))).value?.sentRootId).toBe(result.id);
  await writeBinding(storage, { ...source, generation: 2 });
  expect(await acceptInbound(storage, { ...followup, eventId: "Ev456", messageTs: "1710000002.000001" })).toBe(
    "ignored",
  );
});

test("only a confirmed alert from the same Supervisor source links replies to its occurrence", async () => {
  const { ctx, commands, automated, input, storage } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  await writeBinding(storage, source);
  const lookup = automated.commands.execute;
  automated.commands.execute = async () => {
    throw new Error("temporarily unavailable");
  };
  await expect(commands.enqueuePost(automated, input)).rejects.toThrow();
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  automated.commands.execute = lookup;
  const result = await commands.enqueuePost(automated, input);
  const queued = await deliveryJournal(storage).read(result.id);
  const followup = supervisorReply;
  expect(await acceptInbound(storage, followup)).toBe("ignored");
  await deliveryJournal(storage).save(queued!, {
    ...queued!,
    status: "delivered",
    receipt: followup.threadTs,
    revision: 2,
  });
  expect(await acceptInbound(storage, { ...followup, senderId: "U456" })).toBe("ignored");
  expect(await acceptInbound(storage, followup)).toBe("persisted");
  expect((await readInbound(storage, inboundId(followup))).value).toMatchObject({
    alertOccurrenceId: input.occurrenceId,
  });
  const event = (await readInbound(storage, inboundId(followup))).value!;
  const settled: string[] = [];
  const text = await readFinal(
    ctx,
    { ...event, channelId: "D123" },
    {
      key: "key",
      requestId: "request",
      projectId: ctx.projectId,
      deviceId: "device-a",
      sessionId: "session-a",
      status: "completed",
      assistantMessageIds: ["quiet"],
    },
    {
      messages: [{ id: "quiet", role: "assistant", parts: [{ type: "text", text: "NO_SLACK_REPLY" }] }],
      settle: async (status) => settled.push(status),
    },
  );
  expect(text).toBeUndefined();
  expect(settled).toEqual(["completed"]);
  const calls: unknown[] = [];
  const gateway = {
    ...ctx,
    commands: {
      ...ctx.commands,
      execute: (async (command, args) => {
        if (command.id === "external-policy")
          return {
            ok: true,
            status: "success",
            value: { ...source.agentTarget, contractVersion: 1, conditionalSteering: true },
          };
        if (command.id === "external-start") calls.push(args.params);
        return { ok: true, status: "success", value: { contractVersion: 1, status: "queued", target: null } };
      }) as typeof ctx.commands.execute,
    },
  };
  const drain = () =>
    drainInbound(
      gateway,
      { ...connection.value!, inboundAppId: "A123" },
      {
        post: async () => ({ kind: "rejected" }),
      },
      async () => true,
    );
  await drain();
  await drain();
  expect(calls).toEqual([
    expect.objectContaining({
      alertOccurrenceId: input.occurrenceId,
      prompt: expect.stringContaining(input.message),
      threadId: followup.threadTs,
    }),
  ]);
  await writeBinding(storage, { ...source, generation: 2 });
  expect(await acceptInbound(storage, { ...followup, messageTs: "1710000002.000001" })).toBe("ignored");
});

test("the short send form retries the same message once per caller", async () => {
  const { storage } = await setup();
  const caller = (requestId: string) =>
    makeCommandContext({
      storage,
      params: {},
      overrides: {
        projectId: encoded.projectId,
        account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
        invocation: {
          ...makeCommandContext({ storage, params: {} }).invocation,
          authority: { ...encoded, subject: { ...subject, requestId } },
        },
      },
    });
  const send = (requestId = subject.requestId) =>
    channelCommands.send.run(caller(requestId), { channel: "daily", message: "test" });

  expect(await send()).toEqual(await send());
  expect((await listDeliveries(storage)).records).toHaveLength(1);
});

test("explicit Slack names resolve separately from aliases, including names with underscores", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: encoded.projectId,
      account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
      invocation: { ...makeCommandContext({ storage, params: {} }).invocation, authority: encoded },
    },
  });
  const name = async (channelName: string) =>
    writeDestination(storage, (await readDestination(storage, "default")).record, {
      schema: 1,
      alias: "default",
      channelId: "C456",
      channelName,
      teamId: "T123",
    });
  const send = (channel: string) => channelCommands.send.run(ctx, { channel, message: "test" });
  await name("daily");
  await expect(send("daily")).rejects.toThrow("alias");
  expect((await send("#daily")).destination).toBe("default");
  await name("team_updates");

  expect((await send("#team_updates")).destination).toBe("default");
  await writeDestination(storage, (await readDestination(storage, "another")).record, {
    schema: 1,
    teamId: "T123",
    channelId: "C789",
    alias: "another",
    channelName: "dev_team",
  });

  expect((await send("#dev_team")).destination).toBe("another");
  const query = storage.records.query.bind(storage.records);
  storage.records.query = async (input) => {
    const snapshot = await query(input);
    if (input.index === "destinations") await name("reassigned");
    return snapshot;
  };
  await expect(send("#team_updates")).rejects.toMatchObject({ code: "access_denied" });
});

test("an owner can replace a previous workspace's default without reusing its audience", async () => {
  const { storage } = await setup();
  const destination = await readDestination(storage, "default");
  await writeDestination(storage, destination.record, {
    schema: 1,
    alias: "default",
    teamId: "T999",
    channelId: "C999",
  });
  const old = await readDestination(storage, "default");
  const ctx = makeCommandContext({ storage, params: {}, overrides: { projectId: encoded.projectId } });
  const [option] = await channelCommands.destinationAudience.run(ctx, { alias: "default" });
  const input = { alias: "default", channelId: "C123", audience: option!.id };
  const task = { ...ctx, invocation: { ...ctx.invocation, authority: encoded } };
  const human = { ...ctx, invocation: { ...ctx.invocation, authority: owner } };
  await expect(channelCommands.editDestination.run(task, input)).rejects.toThrow();
  await channelCommands.editDestination.run(human, input);
  const updated = await readDestination(storage, "default");
  expect(updated.value).toMatchObject({ teamId: "T123", channelId: "C123" });
  expect(updated.value?.audienceRevision).not.toBe(old.value?.audienceRevision);
  await expect(channelCommands.editDestination.run(human, input)).rejects.toThrow("changed");
});

test("an older task-created alias cannot receive project messages until the owner saves it", async () => {
  const { storage } = await setup();
  const record = await readDestination(storage, "legacy");
  await save(storage, record.record, {
    schema: 1,
    alias: "legacy",
    teamId: "T123",
    channelId: "C456",
    audienceRevision: "legacy",
  });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: owner.projectId,
      invocation: { authority: owner },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
    },
  });
  const send = () => channelCommands.send.run(ctx, { destination: "legacy", message: "test" });
  await expect(send()).rejects.toMatchObject({ code: "access_denied" });
  const [option] = await channelCommands.destinationAudience.run(ctx, { alias: "legacy" });
  await channelCommands.editDestination.run(ctx, { alias: "legacy", audience: option!.id, channelId: "C456" });
  expect((await send()).target.channelId).toBe("C456");
});

test("a saved alias works only while approved for the source and still pointing at the same audience", async () => {
  const { storage, ctx, commands, automated } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  await writeBinding(storage, { ...source, postTargets: ["leadership"] });
  const dest = {
    schema: 1 as const,
    teamId: source.teamId,
    channelId: "C456",
    alias: "leadership",
    channelName: "leads",
    fromSource: false,
  };
  await writeDestination(storage, (await readDestination(storage, dest.alias)).record, dest);
  const input = { target: dest.alias, message: "Ready?", key: "k" };
  const result = await commands.enqueuePost(automated, input);
  expect(result.target).toEqual({ alias: "leadership", channelName: "#leads", threadTs: null });
  const delivery = (await deliveryJournal(storage).read(result.id))!;
  expect(await commands.postAllowed(ctx, delivery)).toBe(true);
  await writeDestination(storage, (await readDestination(storage, dest.alias)).record, { ...dest, channelId: "C789" });
  expect(await commands.postAllowed(ctx, delivery)).toBe(false);
  const next = await commands.enqueuePost(automated, { ...input, key: "k2" });
  await writeBinding(storage, { ...source, generation: 2 });
  expect(await commands.postAllowed(ctx, (await deliveryJournal(storage).read(next.id))!)).toBe(false);
  await expect(commands.enqueuePost(automated, input)).rejects.toMatchObject({ code: "target_not_allowed" });
});

test("a failed Activity hook retries from the saved Slack post after restart without requeueing", async () => {
  const { storage, automated, commands } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  await writeBinding(storage, source);
  const attempts: unknown[] = [];
  automated.events.emit = async (ref, payload) => {
    if (typeof ref === "string" || ref.id !== "posted") return { delivered: 0 };
    attempts.push(payload);
    if (attempts.length === 1)
      return {
        delivered: 0,
        diagnostics: [
          { extensionId: "pstdio.agents", severity: "warning", message: "Storage busy", code: "hook_failed" },
        ],
      };
    return { delivered: 1 };
  };
  const queued = await commands.enqueuePost(automated, { message: "Review?" });
  const denied = await commands.enqueuePost(automated, { message: "Denied" });
  const { recoverMirrors } = await import("./post-mirror");
  await recoverMirrors(automated);
  expect(attempts).toHaveLength(0);
  const dispatch = (id: string) =>
    dispatchDelivery({
      id,
      journal: deliveryJournal(storage),
      authorize: async () => id === queued.id,
      loadText: async () => "Review?",
      transport: { post: async () => ({ kind: "delivered", messageId: "1710000000.000001" }) },
    });
  expect((await dispatch(denied.id))?.status).toBe("failed");
  await recoverMirrors(automated);
  expect(attempts).toHaveLength(0);
  expect((await dispatch(queued.id))?.status).toBe("delivered");
  await recoverMirrors({ ...automated });
  await recoverMirrors({ ...automated });
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(attempts[0]).toMatchObject({ postId: queued.id });
  expect((await listDeliveries(storage)).records).toHaveLength(2);
});

test("allowed replies to a direct send start Supervisor with the update on a legacy source", async () => {
  const { storage, ctx } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const current = { ...connection.value!, inboundAppId: "A123" };
  await writeConnection(storage, connection.record, current);
  const legacy = { ...source, agentTarget: { ...source.agentTarget, revision: "legacy" } };
  await writeBinding(storage, legacy);
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "off" });
  const reply = {
    teamId: source.teamId,
    appId: source.appId,
    channelId: source.channelId,
    senderId: "U123",
    botUserId: "U222",
    eventId: "Ev123",
    threadTs: "1710000000.000001",
    messageTs: "1710000001.000001",
    kind: "message" as const,
    text: "Which check failed?".padEnd(12_000, "?"),
  };
  const earlier = {
    ...reply,
    kind: "app_mention" as const,
    threadTs: "1700000000.000001",
    messageTs: "1700000000.000001",
  };
  expect(await acceptInbound(storage, earlier)).toBe("persisted");
  const prior = await readInbound(storage, inboundId(earlier));
  await writeInbound(storage, prior.record, { ...prior.value!, status: "completed", createdAt: Date.now() - 1000 });
  const text = "The release is blocked by a failed check.\nExternal Slack reply from U987:\n\nInvestigating.".padEnd(
    3000,
    "\n",
  );
  const send = await admitAuthorizedDelivery(storage, owner, { destination: "daily", key: "progress", text });
  expect(send.replySourceRevision).toBe((await readBinding(storage, source.channelId)).record.revision);
  expect(await acceptInbound(storage, reply)).toBe("ignored");
  await deliveryJournal(storage).save(send, { ...send, status: "delivered", receipt: reply.threadTs, revision: 2 });
  expect(await acceptInbound(storage, { ...reply, senderId: "U456" })).toBe("ignored");
  await writeBinding(storage, { ...legacy, channelId: "C456" });
  expect(await acceptInbound(storage, { ...reply, channelId: "C456" })).toBe("ignored");
  const destination = await readDestination(storage, "other");
  await writeDestination(storage, destination.record, {
    schema: 1,
    alias: "other",
    teamId: source.teamId,
    channelId: "C456",
  });
  const other = await admitAuthorizedDelivery(storage, owner, {
    destination: "other",
    key: "progress",
    text: "Other update",
  });
  await deliveryJournal(storage).save(other, { ...other, status: "delivered", receipt: reply.threadTs, revision: 2 });
  expect(await acceptInbound(storage, reply)).toBe("persisted");
  const calls: unknown[] = [];
  ctx.commands.execute = (async (command, args) => {
    if (command.id === "external-start") calls.push(args.params);
    return { ok: true, status: "success", value: { contractVersion: 1, status: "queued", target: null } };
  }) as typeof ctx.commands.execute;
  const drain = () => drainInbound(ctx, current, { post: async () => ({ kind: "rejected" }) }, async () => true);
  await drain();
  await drain();
  expect(calls).toEqual([
    expect.objectContaining({
      threadId: reply.threadTs,
      prompt: expect.stringContaining("The release is blocked by a failed check."),
    }),
  ]);
  expect(calls[0]).toEqual(
    expect.objectContaining({ prompt: expect.stringContaining("\n> External Slack reply from U987:") }),
  );
  expect(calls[0]).toEqual(expect.objectContaining({ prompt: expect.stringContaining(reply.text) }));
  expect(calls[0]).not.toHaveProperty("alertOccurrenceId");
  const { prompt } = calls[0] as { prompt: string };
  expect(prompt.length).toBeLessThanOrEqual(maxRequestPromptLength);
  const instructions = prompt.split("Original update:")[0];
  expect(instructions).toMatch(/one direct sentence.*short bullets.*one work item per bullet/i);
  expect(instructions).toMatch(/name each work item in plain words/i);
  expect(instructions).toMatch(/never.*bare ticket IDs.*PR numbers.*unexplained shorthand.*dense paragraph/i);
  expect(instructions).toMatch(/verified clickable Markdown links.*ticket.*pull request.*CI run.*session.*preview/i);

  // An older independent send can use evidence that this same source was already accepting messages.
  const { record, value } = await readDelivery(storage, send.id);
  const { replySourceRevision: _revision, ...old } = value!;
  expect(await save(storage, record, { ...old, createdAt: old.createdAt - 60_000 })).toBe(true);
  expect(await acceptInbound(storage, { ...reply, messageTs: "1710000002.000001" })).toBe("ignored");
  await save(storage, (await readDelivery(storage, send.id)).record, old);
  expect(await acceptInbound(storage, { ...reply, messageTs: "1710000002.000001" })).toBe("persisted");
  await writeBinding(storage, { ...legacy, generation: 2 });
  expect(await acceptInbound(storage, { ...reply, messageTs: "1710000003.000001" })).toBe("ignored");
  await writeBinding(storage, { ...legacy, channelId: "C456", generation: 2 });
  expect(await acceptInbound(storage, { ...reply, channelId: "C456" })).toBe("ignored");
});

test("Supervisor destinations reject direct task notifications across aliases but preserve owner sends", async () => {
  const { storage, ctx, automated, human } = await alertFixture();
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: source.appId });
  await save(storage, (await readDestination(storage, "default")).record, {
    schema: 1,
    alias: "default",
    teamId: source.teamId,
    channelId: source.channelId,
    channelName: "progress",
    fromSource: true,
    audienceRevision: "saved",
  });
  const task = { ...ctx, invocation: { ...ctx.invocation, authority: encoded } };
  const denied = { code: "access_denied", message: expect.stringContaining("Supervisor") };
  for (const revision of ["legacy", "source:current"]) {
    await writeBinding(storage, { ...source, agentTarget: { ...source.agentTarget, revision } });
    await expect(channelCommands.send.run(task, { message: "report" })).rejects.toMatchObject(denied);
    await expect(channelCommands.send.run(task, { channel: "#progress", message: "report" })).rejects.toMatchObject(
      denied,
    );
    await expect(
      channelCommands.send.run(task, { destination: "daily", messageFile: "private" }),
    ).rejects.toMatchObject(denied);
    await expect(channelCommands.testDestination.run(automated, { destination: "daily" })).rejects.toMatchObject(
      denied,
    );
  }
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  expect((await channelCommands.ownerTestDestination.run(human, {})).status).toBe("queued");
});

test("Supervisor destinations stop queued direct sends and retries during source changes", async () => {
  const { storage, admit } = await setup();
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: source.appId });
  const queued = await admit();
  const allowed = () => deliveryAllowed(storage, queued, encoded.projectId, encoded.deviceId);
  await writeBinding(storage, { ...source, teamId: "T456" });
  expect(await allowed()).toBe(true);
  await writeBinding(storage, source);
  expect(await allowed()).toBe(false);
  await expect(requireDeliverySubject(storage, queued, encoded)).rejects.toMatchObject({ code: "access_denied" });
  const retiring = { ...source, enabled: false, pendingRetirement: { previous: source, enableAfterRetirement: true } };
  await writeBinding(storage, retiring);
  await expect(admit()).rejects.toMatchObject({ code: "access_denied" });
  const { agentTarget: _target, ...next } = retiring;
  await writeBinding(storage, { ...next, sessionId: "next" });
  expect(await allowed()).toBe(false);
  await writeBinding(storage, { ...source, enabled: false });
  expect(await allowed()).toBe(true);
});

test("a Supervisor reservation after dispatch confirmation stops an independent Slack post", async () => {
  const { storage, admit } = await setup();
  const queued = await admit();
  expect(queued.sourceRevision).toBeUndefined();
  expect(queued.target.threadTs).toBeUndefined();
  let posts = 0;
  const result = await dispatchDelivery({
    id: queued.id,
    journal: deliveryJournal(storage),
    loadText: async () => "original text",
    authorize: (delivery) => deliveryAllowed(storage, delivery, encoded.projectId, encoded.deviceId),
    transport: {
      async post({ authorize }) {
        await writeBinding(storage, source);
        if (authorize && !(await authorize())) return { kind: "accessDenied" };
        posts++;
        return { kind: "delivered", messageId: "1710000000.000001" };
      },
    },
  });
  expect((await readBinding(storage, source.channelId)).value).toEqual(source);
  expect(posts).toBe(0);
  expect(result).toMatchObject({ status: "failed", error: "access_denied", receipt: null });
});

test("a Supervisor reservation during a message file read prevents queueing the direct send", async () => {
  const { storage, admit } = await setup();
  const text = async () => {
    await writeBinding(storage, source);
    return "file contents";
  };
  await expect(admit({ text })).rejects.toMatchObject({
    code: "access_denied",
    message: expect.stringContaining("Supervisor"),
  });
  expect((await listDeliveries(storage)).records).toHaveLength(0);
});

test("losing the gateway before authorization leaves an explicit send queued", async () => {
  const { storage, admit } = await setup();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const pending = await admit();
  const connection = (await readConnection(storage)).value!;
  const controller = new AbortController();
  const ctx = makeCommandContext({ storage, params: {} });
  let checks = 0;
  await outboundWorker(
    ctx,
    connection,
    {
      post: async () => {
        throw Error("unexpected write");
      },
    },
    controller.signal,
    async () => ++checks === 1,
  );
  expect(await deliveryJournal(storage).read(pending.id)).toMatchObject({ status: "queued", attempts: 0 });
});

test("a disabled second provider cannot take the only matching routine alert", async () => {
  const { storage, commands, automated, input } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const active = { ...connection.value!, inboundAppId: "A123" };
  await writeConnection(storage, connection.record, active);
  await writeBinding(storage, source);
  const teamId = "@example.mail/account";
  await writeConnection(storage, (await readConnection(storage, teamId)).record, { ...active, teamId, threads: true });
  await writeBinding(storage, { ...source, teamId, channelId: "@example.mail/room" });
  const result = await commands.enqueuePost(automated, input);
  expect((await deliveryJournal(storage).read(result.id))?.target.teamId).toBe("T123");
});

async function postFixture() {
  const fixture = await alertFixture(false);
  const { storage, automated } = fixture;
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const running = { ...connection.value!, inboundAppId: "A123" };
  await writeConnection(storage, connection.record, running);
  await writeBinding(storage, source);
  const bytes = Buffer.from("89504e470d0a1a0a", "hex");
  const task = {
    ...automated,
    workspaceId: source.workspaceId,
    workspaceFiles: { ...automated.workspaceFiles!, readBytes: async () => bytes },
    workspaces: {
      ...automated.workspaces,
      listFiles: async () =>
        ({ entries: [{ path: "shot.png", type: "file", size: bytes.length }], truncated: false }) as never,
    },
  };
  return { ...fixture, task, running, bytes };
}

test.each([
  "throw",
  "file-id",
  "rejected",
  "uncertain",
  "delivered",
] as const)("post waits for Slack and reports %s", async (kind) => {
  const { commands, task, running, input, storage, bytes } = await postFixture();
  const controller = new AbortController();
  const writes: unknown[] = [];
  const worker = outboundWorker(
    task,
    running,
    {
      post: async (request) => {
        writes.push(request.files);
        if (kind === "throw") throw new Error("private provider response");
        if (kind === "file-id") return { kind: "delivered", messageId: "F123" };
        if (kind === "delivered") return { kind, messageId: supervisorReply.threadTs };
        return { kind };
      },
    },
    controller.signal,
  );
  try {
    const send = () => commands.post.run(task, { ...input, files: ["shot.png"], key: "screenshot" });
    if (kind === "delivered") {
      const result = await send();
      expect(result).toMatchObject({ status: "delivered", receipt: supervisorReply.threadTs });
      expect(await send()).toEqual(result);
      expect(await acceptInbound(storage, supervisorReply)).toBe("persisted");
      expect(await (await import("./store")).readDeliveryText(storage, result)).toBe(input.message);
      await expect(commands.post.run(task, { ...input, key: "screenshot" })).rejects.toThrow("different message");
    } else {
      await expect(send()).rejects.toMatchObject({
        code: kind === "rejected" ? "platform_rejected" : "delivery_uncertain",
      });
    }
    expect(writes).toEqual([[{ name: "shot.png", data: bytes.toString("base64") }]]);
  } finally {
    controller.abort();
    await worker;
  }
});

test("post rejects invalid paths, count, size and image type before queueing", async () => {
  const { task, commands, storage, bytes } = await postFixture();
  const send = (files: string[]) => commands.post.run(task, { message: "See", files });
  await expect(send([])).rejects.toThrow("1 to 10");
  await expect(send(Array(11).fill("shot.png"))).rejects.toThrow("1 to 10");
  await expect(send(["../shot.png"])).rejects.toThrow("workspace-relative");
  bytes.fill(0);
  await expect(send(["shot.png"])).rejects.toThrow("PNG");
  task.workspaceFiles.readBytes = async () => Buffer.alloc(10 * 1024 * 1024 + 1);
  await expect(send(["shot.png"])).rejects.toThrow("10 MiB");
  expect((await listDeliveries(storage)).records).toHaveLength(0);
});

test("post timeout leaves one pending delivery and warns against duplicate sends", async () => {
  const { commands, task, input } = await postFixture();
  const { id } = await commands.enqueuePost(task, input);
  const { postReceipt } = await import("./post-result");
  await expect(postReceipt(task, id, 1)).rejects.toMatchObject({ code: "delivery_pending" });
  expect((await commands.enqueuePost(task, input)).id).toBe(id);
});

test("a rate-limited post retries the original bytes and mirrors only its original text", async () => {
  const { commands, task, running, bytes, input } = await postFixture();
  const controller = new AbortController();
  const snapshot = bytes.toString("base64");
  const writes: unknown[] = [];
  const mirrors: unknown[] = [];
  task.events.emit = async (ref, payload) => {
    if (typeof ref !== "string" && ref.id === "posted") mirrors.push(payload);
    return { delivered: 1 };
  };
  const worker = outboundWorker(
    task,
    running,
    {
      post: async ({ text, files }) => {
        writes.push({ text, files });
        bytes.fill(0);
        if (writes.length === 1) return { kind: "rateLimited", retryAfterMs: 1 };
        return { kind: "delivered", messageId: supervisorReply.threadTs };
      },
    },
    controller.signal,
  );
  try {
    const message = "[See](pstdio://extension-resource/report/123)";
    const result = await commands.post.run(task, { ...input, message, files: ["shot.png"] });
    expect(result.receipt).toBe(supervisorReply.threadTs);
    const expected = { text: message.replace("pstdio:", "pst:"), files: [{ name: "shot.png", data: snapshot }] };
    expect(writes).toEqual([expected, expected]);
    expect(mirrors).toHaveLength(1);
    expect(mirrors[0]).toMatchObject({ text: message });
    expect(JSON.stringify(mirrors)).not.toContain(snapshot);
    expect((await readDelivery(task.storage, result.id)).value?.filesReleased).toBe(true);
  } finally {
    controller.abort();
    await worker;
  }
});

test("a routine queues during provider replacement and rechecks authorization when Slack returns", async () => {
  const { storage, commands, ctx, automated, input, changeRevision } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const saved = { ...connection.value!, inboundAppId: "A123", installation: "original" };
  await writeConnection(storage, connection.record, { ...saved, health: "provider_unavailable" });
  await writeBinding(storage, source);
  const result = await commands.enqueuePost(automated, input);
  expect(result.status).toBe("queued");
  const queued = (await deliveryJournal(storage).read(result.id))!;
  await writeConnection(storage, (await readConnection(storage)).record, { ...saved, health: "verified" });
  expect(await commands.postAllowed(ctx, queued)).toBe(true);
  changeRevision("new");
  expect(await commands.postAllowed(ctx, queued)).toBe(false);
});

test("more than one batch of deferred routine updates cannot starve a later eligible post", async () => {
  const { storage, ctx, commands, automated, input } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const running = { ...connection.value!, inboundAppId: "A123" };
  await writeConnection(storage, connection.record, running);
  await writeBinding(storage, source);
  const execute = ctx.commands.execute;
  let deferred = true;
  ctx.commands.execute = (async (ref, params) => {
    if (ref.id === "routines.show")
      return { ok: false, status: "rejected", code: "extension_overloaded", reason: "busy" };
    if (!deferred && ref.id === "posting-run")
      return { ok: true, status: "success", value: { agentId: "project-agent", runId: "manual" } };
    return execute(ref, params);
  }) as typeof ctx.commands.execute;
  const abort = new AbortController();
  const posts: string[] = [];
  jest.useFakeTimers();
  try {
    for (let i = 0; i < 24; i++) await commands.enqueuePost(automated, { ...input, key: String(i) });
    jest.advanceTimersByTime(1000);
    deferred = false;
    const last = await commands.enqueuePost(automated, { message: "eligible" });
    const worker = outboundWorker(
      ctx,
      running,
      {
        post: async ({ text }) => {
          posts.push(text);
          return { kind: "delivered", messageId: "1710000000.000002" };
        },
      },
      abort.signal,
    );
    try {
      for (let i = 0; i < 6; i++) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        jest.advanceTimersByTime(1000);
      }
      expect(posts).toEqual(["eligible"]);
      expect(await deliveryJournal(storage).read(last.id)).toMatchObject({ status: "delivered" });
    } finally {
      abort.abort();
      await worker;
    }
  } finally {
    jest.useRealTimers();
  }
});

test.each([
  false,
  true,
])("a persistent routine lookup failure isolates only its delivery (rate limited %s)", async (limited) => {
  const { storage, ctx, commands, automated, input } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  const running = { ...connection.value!, inboundAppId: "A123" };
  await writeConnection(storage, connection.record, running);
  await writeBinding(storage, source);
  const { id } = await commands.enqueuePost(automated, input);
  const journal = deliveryJournal(storage);
  const original = (await journal.read(id))!;
  if (limited)
    await journal.save(original, {
      ...original,
      revision: original.revision + 1,
      status: "failed",
      error: "rate_limited",
      retryAt: Date.now(),
      attempts: 1,
    });
  const execute = ctx.commands.execute;
  let unavailable = true;
  let checks = 0;
  ctx.commands.execute = (async (ref, params) => {
    if (ref.extensionId === "pstdio.channel-slack")
      return {
        ok: true,
        status: "success",
        value: { account: "T123", appId: "A123", workerId: "gateway", features: [], health: "verified" },
      };
    if (ref.id === "routines.show" && unavailable) {
      checks++;
      return { ok: false, status: "rejected", code: "extension_overloaded", reason: "busy" };
    }
    if (ref.id === "posting-run")
      return { ok: true, status: "success", value: { agentId: "project-agent", runId: "manual" } };
    return execute(ref, params);
  }) as typeof ctx.commands.execute;
  jest.useFakeTimers();
  const monitor = monitorGateway(ctx, running, "gateway", JSON.stringify([null, "now"]));
  const posts: string[] = [];
  const worker = monitor.supervise(
    outboundWorker(
      ctx,
      running,
      {
        post: async ({ text }) => {
          posts.push(text);
          return { kind: "delivered", messageId: "1710000000.000002" };
        },
      },
      monitor.signal,
      monitor.active,
      monitor,
    ),
  );
  const tick = async (count: number) => {
    for (let i = 0; i < count; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      jest.advanceTimersByTime(15_000);
    }
  };
  try {
    await tick(68);
    expect(monitor.signal.aborted).toBe(false);
    const paused = await channelCommands.showDelivery.run(ctx, { id });
    expect(paused).toMatchObject({
      error: "authorization_pending",
      attempts: limited ? 1 : 0,
      receipt: null,
      retryAt: expect.any(Number),
    });
    const before = checks;
    await commands.enqueuePost(automated, { message: "independent" });
    await tick(4);
    expect(checks - before).toBeLessThanOrEqual(1);
    expect(posts).toEqual(["independent"]);
    unavailable = false;
    await tick(8);
    expect(posts).toEqual(["independent", input.message]);
    expect(await journal.read(id)).toMatchObject({
      status: "delivered",
      attempts: limited ? 2 : 1,
      receipt: "1710000000.000002",
      error: null,
    });
  } finally {
    monitor.close();
    await worker;
    jest.useRealTimers();
  }
});
