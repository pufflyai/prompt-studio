import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { admitAuthorizedDelivery, deliveryGrantAllows, issueOutboundGrant, revokeOutboundGrant } from "./authorization";
import { channelCommands } from "./commands";
import { outboundWorker } from "./outbound";
import {
  channelIndexes,
  deliveryJournal,
  listDeliveries,
  readConnection,
  readDestination,
  writeConnection,
  writeDestination,
} from "./store";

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
  expect(await deliveryGrantAllows(storage, pending, "project-a", now)).toBe(true);
  await revokeOutboundGrant(storage, owner, grant.id, now);
  expect(await deliveryGrantAllows(storage, pending, "project-a", now)).toBe(false);
  expect(await admit()).toEqual(pending);
});

test("an alias edit cannot redirect an existing grant, including when the alias changes back", async () => {
  const { storage, admit } = await setup();
  const pending = await admit();
  const previous = await readDestination(storage, "daily");
  await writeDestination(storage, previous.record, { ...previous.value!, channelId: "C999" });
  const edited = await readDestination(storage, "daily");
  await writeDestination(storage, edited.record, previous.value!);
  expect(await deliveryGrantAllows(storage, pending, "project-a", now)).toBe(false);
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
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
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

test("only an approved Supervisor routine can queue an urgent alert and disabling it fences pending posts", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    projectId: owner.projectId,
    params: {},
    overrides: {
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
    },
  });
  let revision = "approved";
  ctx.commands.execute = (async () => ({
    ok: true,
    status: "success",
    value: { id: "routine", revision, deviceId: owner.deviceId, enabled: true, agentEnabled: true },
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
  revision = "paused";
  expect(await commands.alertAllowed(ctx, queued!)).toBe(false);
  revision = "approved";
  expect(commands.alertParams.routineId.required).not.toBe(true);
  await commands.configureAlerts.run(human, { destination: "" });
  expect(await commands.alertAllowed(ctx, queued!)).toBe(false);
});

test("Slack owners can select an enabled routine and exact audience and see when approval needs renewal", async () => {
  const { storage } = await setup();
  const ctx = makeCommandContext({
    storage,
    projectId: owner.projectId,
    params: {},
    overrides: { account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) } },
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
        account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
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
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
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
