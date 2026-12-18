import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { admitAuthorizedDelivery, deliveryAllowed, requireDeliverySubject } from "./authorization";
import { channelCommands } from "./commands";
import { dispatchDelivery } from "./delivery";
import { acceptInbound, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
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
import { readFinal } from "./thread-reply";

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

async function alertFixture() {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    projectId: owner.projectId,
    params: {},
    overrides: {
      account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) },
    },
  });
  let revision = "approved";
  let profile = "source:current";
  let enabled = true;
  function lookup(id: string) {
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
  const send = () => commands.post.run(automated, input);
  await expect(commands.post.run(human, input)).rejects.toThrow();
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, { ...source, agentTarget: { ...source.agentTarget, agentId: "other" } });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, { ...source, agentTarget: { ...source.agentTarget, revision: "legacy" } });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeBinding(storage, source);
  await writeBinding(storage, { ...source, channelId: "C456" });
  await expect(send()).rejects.toMatchObject({ code: "channel_unavailable" });
  await writeDestination(storage, (await readDestination(storage, "default")).record, {
    schema: 1,
    alias: "default",
    channelId: "C123",
    teamId: "T123",
  });
  await expect(commands.post.run(automated, { ...input, target: "leadership" })).rejects.toMatchObject({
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
  await expect(commands.post.run(automated, input)).rejects.toThrow();
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  automated.commands.execute = lookup;
  const result = await commands.post.run(automated, input);
  const queued = await deliveryJournal(storage).read(result.id);
  const followup = {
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
  const result = await commands.post.run(automated, input);
  expect(result.target).toEqual({ alias: "leadership", channelName: "#leads", threadTs: null });
  const delivery = (await deliveryJournal(storage).read(result.id))!;
  expect(await commands.postAllowed(ctx, delivery)).toBe(true);
  await writeDestination(storage, (await readDestination(storage, dest.alias)).record, { ...dest, channelId: "C789" });
  expect(await commands.postAllowed(ctx, delivery)).toBe(false);
  const next = await commands.post.run(automated, { ...input, key: "k2" });
  await writeBinding(storage, { ...source, generation: 2 });
  expect(await commands.postAllowed(ctx, (await deliveryJournal(storage).read(next.id))!)).toBe(false);
  await expect(commands.post.run(automated, input)).rejects.toMatchObject({ code: "target_not_allowed" });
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
  await commands.post.run(automated, { message: "Review?" });
  const { recoverMirrors } = await import("./post-mirror");
  await recoverMirrors({ ...automated });
  await recoverMirrors({ ...automated });
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect((await listDeliveries(storage)).records).toHaveLength(1);
});
