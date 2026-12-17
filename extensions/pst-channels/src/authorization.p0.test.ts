import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { admitAuthorizedDelivery, deliveryGrantAllows, issueOutboundGrant, revokeOutboundGrant } from "./authorization";
import { channelCommands } from "./commands";
import { acceptInbound, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import { outboundWorker } from "./outbound";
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
const now = 1_000_000;
const setup = async (clock = now) => {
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
  const grant = await issueOutboundGrant(
    storage,
    owner,
    { subject, destination: "daily", expiresAt: clock + 60_000, maxDeliveries: 1 },
    clock,
  );
  const admit = (override: Partial<Parameters<typeof admitAuthorizedDelivery>[2]> = {}, authority = encoded) =>
    admitAuthorizedDelivery(
      storage,
      authority,
      { grantId: grant.id, destination: "daily", key: "key-a", text: "original text", ...override },
      clock,
    );
  return { storage, grant, admit };
};

test("concurrent same-key admission shares a single reservation and preserves the payload", async () => {
  const { storage, admit } = await setup();
  const receipts = await Promise.all([admit(), admit()]);
  expect(receipts[0]).toEqual(receipts[1]);
  expect((await listDeliveries(storage)).records).toHaveLength(1);
  expect(await deliveryJournal(storage).read(receipts[0].id)).toMatchObject({ status: "queued" });
  await expect(admit({ key: "key-b" })).rejects.toMatchObject({ code: "quota_exhausted" });
  await expect(admit({ text: "different payload" })).rejects.toMatchObject({ code: "idempotency_conflict" });
});

test("wrong task, project and destination cannot make a delivery and revocation also fences the queued worker", async () => {
  const { storage, grant, admit } = await setup();
  await expect(admit({}, { ...encoded, subject: { ...subject, requestId: "wrong" } })).rejects.toMatchObject({
    code: "access_denied",
  });
  await expect(admit({}, { ...encoded, projectId: "other-project" })).rejects.toMatchObject({ code: "access_denied" });
  await expect(admit({ destination: "ungranted" })).rejects.toMatchObject({ code: "access_denied" });
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  const pending = await admit();
  expect(await deliveryGrantAllows(storage, pending, "project-a", owner.deviceId, now)).toBe(true);
  expect(await deliveryGrantAllows(storage, pending, "project-a", "other-device", now)).toBe(false);
  await revokeOutboundGrant(storage, owner, grant.id, now);
  expect(await deliveryGrantAllows(storage, pending, "project-a", owner.deviceId, now)).toBe(false);
  expect(await admit()).toEqual(pending);
});

test("an alias edit cannot redirect an existing grant, including when the alias changes back", async () => {
  const { storage, admit } = await setup();
  const pending = await admit();
  const previous = await readDestination(storage, "daily");
  await writeDestination(storage, previous.record, { ...previous.value!, channelId: "C999" });
  const edited = await readDestination(storage, "daily");
  await writeDestination(storage, edited.record, previous.value!);
  expect(await deliveryGrantAllows(storage, pending, "project-a", owner.deviceId, now)).toBe(false);
});

test("the owning local worker consumes authorized deliveries and no other task can read a file for a send", async () => {
  const { storage, admit } = await setup(Date.now());
  const controller = new AbortController();
  const readFile = () => {
    throw new Error("Untrusted file must remain unread");
  };
  await expect(
    admit({ text: readFile }, { ...encoded, subject: { ...subject, requestId: "wrong" } }),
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

test("the owning worker keeps running when a delivered status fails to save, and recovers it as uncertain", async () => {
  const { storage, admit } = await setup(Date.now());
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
  ctx.commands.execute = (async () => ({
    ok: true,
    status: "success",
    value: {
      id: "routine",
      agentId: "project-agent",
      revision,
      deviceId: owner.deviceId,
      enabled: true,
      agentEnabled: true,
    },
  })) as typeof ctx.commands.execute;
  const commands = await import("./supervisor-alerts");
  const input = {
    occurrenceId: "a".repeat(64),
    routineId: "routine",
    routineRevision: "approved",
    message: "Release blocked. Approve the rollback?",
  };
  const worker = {
    ...encoded,
    subject: {
      kind: "automation" as const,
      deviceId: owner.deviceId,
      commandRef: "pstdio.agents.command.routines.dispatch-batch",
      runId: "worker",
    },
  };
  const automated = { ...ctx, invocation: { ...ctx.invocation, authority: worker } };
  const human = { ...ctx, invocation: { ...ctx.invocation, authority: owner } };
  return {
    ctx,
    commands,
    automated,
    human,
    input,
    storage,
    changeRevision: (value: string) => {
      revision = value;
    },
  };
}

test("only an approved Supervisor routine can queue an urgent alert and disabling it fences pending posts", async () => {
  const { ctx, commands, automated, human, input, storage, changeRevision } = await alertFixture();
  expect(await commands.queueAlert.run(automated, input)).toMatchObject({ queued: false });
  await expect(
    commands.configureAlerts.run(automated, {
      destination: "daily",
      routineId: " routine@approved ",
      audience: "T123/C123",
    }),
  ).rejects.toThrow();
  await expect(
    commands.configureAlerts.run(human, {
      destination: "daily",
      routineId: " routine@approved ",
      audience: "T123/C999",
    }),
  ).rejects.toThrow();
  await commands.configureAlerts.run(human, {
    destination: "daily",
    routineId: " routine@approved ",
    audience: "T123/C123",
  });
  await expect(
    commands.configureAlerts.run(human, { destination: "daily", routineId: "routine@old", audience: "T123/C123" }),
  ).rejects.toThrow();
  await expect(commands.queueAlert.run(human, input)).rejects.toThrow();
  expect(await commands.queueAlert.run(automated, { ...input, routineRevision: "changed" })).toMatchObject({
    queued: false,
  });
  expect(await commands.queueAlert.run(automated, { ...input, routineId: "different" })).toMatchObject({
    queued: false,
  });

  expect(await commands.queueAlert.run(automated, input)).toMatchObject({ queued: true });
  await commands.queueAlert.run(automated, input);
  expect((await listDeliveries(storage)).records).toHaveLength(1);
  const queued = await deliveryJournal(storage).read(`alert-${input.occurrenceId}`);
  expect(await commands.alertAllowed(ctx, queued!)).toBe(true);
  changeRevision("paused");
  expect(await commands.alertAllowed(ctx, queued!)).toBe(false);
  changeRevision("approved");
  expect(commands.alertParams.routineId.required).not.toBe(true);
  const other = { ...human, invocation: { ...human.invocation, authority: { ...owner, deviceId: "other" } } };
  await expect(commands.configureAlerts.run(other, { destination: "" })).rejects.toThrow();
  expect(await commands.alertAllowed(ctx, queued!)).toBe(true);
  await commands.configureAlerts.run(human, { destination: "" });
  expect(await commands.alertAllowed(ctx, queued!)).toBe(false);
});

test("only a confirmed alert from the same Supervisor source links replies to its occurrence", async () => {
  const { ctx, commands, automated, human, input, storage } = await alertFixture();
  await storage.records.defineIndexes([...channelIndexes, ...inboxIndexes]);
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  const source = {
    schema: 1 as const,
    generation: 1,
    teamId: "T123",
    channelId: "C123",
    appId: "A123",
    enabled: true,
    workspaceId: "workspace-a",
    senderIds: ["U123"],
    agentTarget: { agentId: "project-agent", revision: "v1" },
  };
  await writeBinding(storage, source);
  await commands.configureAlerts.run(human, {
    destination: "daily",
    routineId: "routine@approved",
    audience: "T123/C123",
  });
  // Existing projects approved the same routine before routes stored its agent ID.
  const route = await storage.records.read(storage.records.id("supervisor-alerts"));
  const { agentId: _agent, ...older } = route.value as Record<string, string>;
  await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId: route.recordId, expectedRevision: route.revision, replace: older }],
  });
  const lookup = automated.commands.execute;
  automated.commands.execute = async () => {
    throw new Error("temporarily unavailable");
  };
  expect(await commands.queueAlert.run(automated, input)).toMatchObject({ queued: false, retry: true });
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  automated.commands.execute = lookup;
  await commands.queueAlert.run(automated, input);
  const queued = await deliveryJournal(storage).read(`alert-${input.occurrenceId}`);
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

test("alerts from another Supervisor keep the configured target for mentions", async () => {
  const { commands, automated, human, input, storage } = await alertFixture();
  const connection = await readConnection(storage);
  await writeConnection(storage, connection.record, { ...connection.value!, inboundAppId: "A123" });
  await writeBinding(storage, {
    schema: 1,
    generation: 1,
    teamId: "T123",
    channelId: "C123",
    appId: "A123",
    enabled: true,
    workspaceId: "workspace-a",
    senderIds: ["U123"],
    agentTarget: { agentId: "other", revision: "v1" },
  });
  await commands.configureAlerts.run(human, {
    destination: "daily",
    routineId: "routine@approved",
    audience: "T123/C123",
  });
  expect(await commands.queueAlert.run(automated, input)).toMatchObject({ queued: true });
  const alert = await deliveryJournal(storage).read(`alert-${input.occurrenceId}`);
  expect(alert?.alertSource).toBeUndefined();
});

test("Slack owners can select an enabled routine and exact audience and see when approval needs renewal", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    projectId: owner.projectId,
    params: {},
    overrides: { account: { projectSyncStatus: async () => ({ state: "synced", offlineReady: true }) } },
  });
  const human = { ...ctx, invocation: { ...ctx.invocation, authority: owner } };
  const routine = {
    id: "routine",
    name: "Check project status",
    revision: "ed172b41-ce93-4ff5-b04e-57ee2adfa294",
    deviceId: owner.deviceId,
    enabled: true,
    agentEnabled: true,
  };
  ctx.commands.execute = (async (ref: { id: string }, input: { params: { agentId?: string } }) => {
    const profile = { id: "original-supervisor", enabled: true, deviceId: owner.deviceId };
    if (ref.id === "list") return { ok: true, status: "success", value: { items: [profile], nextCursor: null } };
    if (ref.id === "routines.list") {
      if (input.params.agentId !== profile.id) throw new Error("Unknown Supervisor.");
      return {
        ok: true,
        status: "success",
        value: { items: [routine, { ...routine, enabled: false, id: "paused" }], nextCursor: null },
      };
    }
    return { ok: true, status: "success", value: routine };
  }) as typeof ctx.commands.execute;
  const { status } = (await import("./connection")).connectionCommands;
  const { routineChoices, destinationChoices, approveAlerts, disableAlerts } = await import("./alert-setup");
  const { channelSettings } = await import("./settings");
  const alertField = async () =>
    (await channelSettings.body.query(ctx)).groups?.[0]?.params.find((item) => item.id === "supervisorAlerts");
  const routines = await routineChoices.run(ctx, {});
  const destinations = await destinationChoices.run(ctx, {});
  expect(routines).toHaveLength(1);
  expect(routines[0].label).toContain(routine.name);
  expect(routines[0].label).toContain(routine.revision.slice(0, 8));
  expect(destinations[0].label).toContain("T123/C123");
  const selection = { routine: routines[0].value, destination: destinations[0].value };
  await expect(approveAlerts.run(ctx, selection)).rejects.toThrow();
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "off" });
  await approveAlerts.run(human, selection);
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "approved" });
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  const approved = await alertField();
  expect(approved).toBeDefined();
  routine.enabled = false;
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "paused" });
  expect(await alertField()).not.toEqual(approved);
  routine.enabled = true;
  routine.revision = "v2";
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "needs_review" });
  await expect(approveAlerts.run(human, selection)).rejects.toThrow();
  selection.routine = (await routineChoices.run(ctx, {}))[0].value;
  await approveAlerts.run(human, selection);
  const target = await readDestination(storage, "daily");
  await writeDestination(storage, target.record, { ...target.value!, channelId: "C456" });
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "needs_review" });
  await expect(approveAlerts.run(human, selection)).rejects.toThrow();
  await expect(disableAlerts.run(ctx, {})).rejects.toThrow();
  await disableAlerts.run(human, {});
  expect(await status.run(ctx, {})).toMatchObject({ supervisorAlerts: "off" });
});

test("the short send form finds only the caller's grant and retries the same message once", async () => {
  const { storage } = await setup(Date.now());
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
  await expect(send("other")).rejects.toThrow();
  expect(await send()).toEqual(await send());
  expect((await listDeliveries(storage)).records).toHaveLength(1);
});

test("explicit Slack names resolve separately from aliases, including names with underscores", async () => {
  const { storage } = await setup(Date.now());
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
  await expect(send("#daily")).rejects.toThrow();
  await name("team_updates");
  await issueOutboundGrant(
    storage,
    owner,
    { subject, destination: "default", expiresAt: Date.now() + 60_000, maxDeliveries: 1 },
    Date.now(),
  );
  expect((await send("#team_updates")).destination).toBe("default");
  await writeDestination(storage, (await readDestination(storage, "another")).record, {
    schema: 1,
    teamId: "T123",
    channelId: "C789",
    alias: "another",
    channelName: "dev_team",
  });
  await expect(send("#dev_team")).rejects.toThrow();
  await issueOutboundGrant(
    storage,
    owner,
    { subject, destination: "another", expiresAt: Date.now() + 60_000, maxDeliveries: 1 },
    Date.now(),
  );
  expect((await send("#dev_team")).destination).toBe("another");
});

test("an owner can replace a previous workspace's default without reusing its grants", async () => {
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
