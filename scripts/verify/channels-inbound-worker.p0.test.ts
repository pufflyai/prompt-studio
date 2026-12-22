import { expect, setSystemTime, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CommandContext, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { gatewayWritePermissions } from "channel-slack/src/gateway-permissions";
import { gatewayStream } from "channel-slack/src/gateway-protocol";
import { gatewayReactions, receiveReactions } from "channel-slack/src/gateway-reactions";
import { gatewayStatus, receiveStatus } from "channel-slack/src/gateway-status";
import { gatewayRequests, serveGatewayPost } from "channel-slack/src/gateway-transport";
import type { SlackMessage } from "channel-slack/src/slack-ingress";
import { openSlackOutbound } from "channel-slack/src/slack-outbound";
import { channelCommands } from "channels/src/commands";
import { type DeliveryTransport, resolveDelivery } from "channels/src/delivery";
import {
  acceptInbound,
  type Binding,
  inboundId,
  inboxIndexes,
  readInbound,
  writeBinding,
  writeInbound,
} from "channels/src/inbound-store";
import { drainInbound } from "channels/src/inbound-worker";
import { conversations } from "channels/src/inspect";
import { recoverReaction } from "channels/src/reaction-recovery";
import { planOpening } from "channels/src/reply-plan";
import { planEarlierReplySegments, planReplySegments } from "channels/src/reply-segments";
import { requestOwner } from "channels/src/request-owner";
import {
  type Connection,
  channelIndexes,
  deliveryJournal,
  listDeliveries,
  readConnection,
  writeConnection,
} from "channels/src/store";
import { replyDelivery } from "channels/src/task-reply";
import { createWorkspaceFilesMount } from "pst-extensions";

const binding: Binding = {
  schema: 1,
  generation: 1,
  enabled: true,
  teamId: "T123",
  appId: "A123",
  channelId: "C123",
  senderIds: ["U123"],
  workspaceId: "workspace-a",
  harness: { harnessId: "fake-harness", model: "fake-model" },
};
const running: Connection = {
  schema: 1,
  generation: 1,
  desired: true,
  teamId: "T123",
  inboundAppId: "A123",
  workspaceId: "workspace-a",
  deviceId: "device-a",
  health: "verified",
  runId: "gateway-run",
};
const root: SlackMessage = {
  appId: "A123",
  botUserId: "U999",
  teamId: "T123",
  channelId: "C123",
  senderId: "U123",
  kind: "app_mention",
  eventId: "Ev123",
  messageTs: "1710000000.000001",
  threadTs: "1710000000.000001",
  text: "start task",
};
const reply: SlackMessage = {
  ...root,
  kind: "message",
  eventId: "Ev124",
  messageTs: "1710000001.000001",
  text: "follow up",
};

const refused = (reason: string) => Object.assign(new Error(reason), { name: "SessionCreateRefused" });

const setup = async (beforeAdmission?: (input: SessionSubmissionInput) => void | Promise<void>) => {
  const submitted: SessionSubmissionInput[] = [];
  const completed = new Map<string, SessionSubmissionReceipt>();
  const posts: Parameters<DeliveryTransport["post"]>[0][] = [];
  const storage = createMemoryStorage({ indexes: [...channelIndexes, ...inboxIndexes] });
  await writeBinding(storage, binding);
  const defaults = makeCommandContext({ storage, params: {} });
  const conversation: Awaited<ReturnType<CommandContext["sessions"]["getConversation"]>> = {
    session: {
      id: "native-session",
      title: "Test",
      status: "completed",
      archived: false,
      agent: "fake-harness",
      cwd: null,
      lastSelectedModel: "fake-model",
      workspaceId: "workspace-a",
      originalSessionId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastRequestStarted: null,
      lastRequestEnded: null,
      usage: null,
      projectId: "project-a",
      agentSessionId: null,
      sessionFileId: null,
      params: null,
    },
    messages: [
      {
        id: "first",
        role: "assistant",
        parts: [
          { type: "tool", tool: "sample" },
          { type: "reasoning", text: "Private reasoning" },
          { type: "text", text: "Final text" },
        ],
      },
      { id: "unrelated", role: "assistant", parts: [{ type: "text", text: "Unrelated output" }] },
    ],
  };
  let loseAdmissionResponse = true;
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project-a",
      sessions: {
        ...defaults.sessions,
        submissions: {
          async get({ key }) {
            return completed.get(key) ?? null;
          },
          async submit(input) {
            await beforeAdmission?.(input);
            const guard = input.precondition;
            if (guard && (await storage.records.read(guard.recordId)).revision !== guard.revision)
              throw refused("The saved state changed before session admission.");
            submitted.push(input);
            const sessionId = input.target.kind === "existing" ? input.target.sessionId : `session-${submitted.length}`;
            const receipt: SessionSubmissionReceipt = {
              key: input.key,
              sessionId,
              requestId: `request-${submitted.length}`,
              projectId: "project-a",
              deviceId: "device-a",
              assistantMessageIds: [],
              status: "running",
            };
            completed.set(input.key, receipt);
            if (loseAdmissionResponse) {
              loseAdmissionResponse = false;
              throw new Error("Response lost after durable admission");
            }
            return receipt;
          },
        },
        getConversation: async () => conversation,
      },
    },
  });
  const transport: DeliveryTransport = {
    async post({ target, text, files }) {
      posts.push({ target, text, ...(files ? { files } : {}) });
      return { kind: "delivered", messageId: "1710000010.123456" };
    },
  };
  const drain = (connection = running) => drainInbound(ctx, connection, transport, async () => true);
  const finish = (index: number, assistantMessageIds = ["first"]) => {
    const key = submitted[index]!.key;
    completed.set(key, { ...completed.get(key)!, status: "completed", assistantMessageIds });
  };
  return { storage, drain, submitted, posts, finish, ctx, transport, completed };
};

test("a lost admission response is recovered, ordered replies reuse the one thread session, and only correlated final text posts", async () => {
  const { storage, drain, submitted, posts, finish } = await setup();
  await acceptInbound(storage, root);
  await acceptInbound(storage, reply);
  const other = { ...root, eventId: "Ev125", messageTs: "1710000002.000001", threadTs: "1710000002.000001" };
  await acceptInbound(storage, other);
  await drain();
  await drain();
  await drain();
  expect(submitted).toHaveLength(2);
  expect(submitted[0]?.target).toMatchObject({ kind: "new", harness: binding.harness });
  expect(submitted[1]?.target).toMatchObject({ kind: "new" });
  expect(posts).toHaveLength(0);
  finish(0);
  await drain({ ...running, generation: 2, runId: "restarted" });
  await drain({ ...running, generation: 2, runId: "restarted" });
  expect(posts).toEqual([
    {
      target: { botUserId: "U999", teamId: "T123", channelId: "C123", threadTs: root.threadTs, generation: 2 },
      text: "Final text",
    },
  ]);
  await drain();
  await drain();
  expect(submitted[2]?.target).toEqual({ kind: "existing", sessionId: "session-1" });
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
});

// The host delivers a steered reply into the running request, so its receipt shares that request.
const joinSteeredReplies = ({ ctx, completed, submitted }: Awaited<ReturnType<typeof setup>>) => {
  const submissions = ctx.sessions.submissions!;
  const submit = submissions.submit.bind(submissions);
  submissions.submit = async (input) => {
    const receipt = await submit(input);
    if (
      input.target.kind !== "existing" ||
      !("steerIfRequestId" in input.target) ||
      input.target.steerIfRequestId !== completed.get(submitted[0]!.key)!.requestId
    )
      return receipt;
    const joined = { ...receipt, requestId: completed.get(submitted[0]!.key)!.requestId };
    completed.set(input.key, joined);
    return joined;
  };
};

const taskCaller = (ctx: CommandContext, storage: CommandContext["storage"], sessionId: string, requestId: string) =>
  makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: ctx.projectId,
      sessions: ctx.sessions,
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      invocation: {
        ...ctx.invocation,
        authority: {
          version: 1,
          projectId: ctx.projectId,
          deviceId: running.deviceId,
          subject: { kind: "session-request", sessionId, requestId, deviceId: running.deviceId },
        },
      },
    },
  });

test("a reply sent while the agent works joins its running request and the thread gets one answer", async () => {
  const fixture = await setup();
  const { storage, drain, submitted, posts, finish } = fixture;
  joinSteeredReplies(fixture);
  await acceptInbound(storage, root);
  for (let pass = 0; pass < 3; pass++) await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("submitted");

  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect(submitted[1]?.target).toMatchObject({
    kind: "existing",
    sessionId: "session-1",
    steerIfRequestId: "request-1",
  });
  expect((await readInbound(storage, inboundId(reply))).value).toMatchObject({
    status: "submitted",
    requestId: "request-1",
    joinedId: inboundId(root),
  });

  finish(0);
  finish(1);
  for (let pass = 0; pass < 4; pass++) await drain();
  expect(posts.map(({ text }) => text)).toEqual(["Final text"]);
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
  expect((await readInbound(storage, inboundId(reply))).value?.status).toBe("completed");
  expect(submitted).toHaveLength(2);
});

test("a joined reply that the agent refuses gets its own request and posts its own answer", async () => {
  const fixture = await setup();
  const { storage, drain, submitted, posts, finish, completed } = fixture;
  joinSteeredReplies(fixture);
  await acceptInbound(storage, root);
  for (let pass = 0; pass < 3; pass++) await drain();
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(reply))).value?.joinedId).toBe(inboundId(root));

  // The agent refused the live input, so the host queued it as its own request.
  const replyKey = submitted[1]!.key;
  completed.set(replyKey, { ...completed.get(replyKey)!, requestId: "request-2", status: "queued" });
  finish(0);
  for (let pass = 0; pass < 3; pass++) await drain();
  expect(posts).toHaveLength(1);
  const requeued = (await readInbound(storage, inboundId(reply))).value;
  expect(requeued).toMatchObject({ status: "submitted", requestId: "request-2" });
  expect(requeued?.joinedId).toBeUndefined();

  finish(1);
  for (let pass = 0; pass < 4; pass++) await drain();
  expect(posts).toHaveLength(2);
  expect((await readInbound(storage, inboundId(reply))).value?.status).toBe("completed");
});

test("the agent can still set the thread's reply after a message joins its request", async () => {
  const fixture = await setup();
  const { storage, drain, posts, finish, ctx } = fixture;
  joinSteeredReplies(fixture);
  await writeConnection(storage, (await readConnection(storage)).record, running);
  await acceptInbound(storage, root);
  for (let pass = 0; pass < 3; pass++) await drain();
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(reply))).value?.joinedId).toBe(inboundId(root));

  const caller = taskCaller(ctx, storage, "session-1", "request-1");
  expect(await channelCommands.reply.run(caller, { message: "One answer for both" })).toMatchObject({
    status: "pending",
  });
  finish(0);
  finish(1);
  for (let pass = 0; pass < 4; pass++) await drain();
  expect(posts.map(({ text }) => text)).toEqual(["One answer for both"]);
});

test("a recovered reply finds the request's owner after the owner has answered", async () => {
  const { storage } = await setup();
  await acceptInbound(storage, root);
  await acceptInbound(storage, reply);
  const settle = async (id: string, fields: Record<string, unknown>) => {
    const { record, value } = await readInbound(storage, id);
    await writeInbound(storage, record!, { ...value!, sessionId: "session-1", requestId: "request-1", ...fields });
  };
  await settle(inboundId(root), { status: "completed" });
  await settle(inboundId(reply), { status: "submitting" });

  const recovered = (await readInbound(storage, inboundId(reply))).value!;
  expect(await requestOwner(storage, recovered, "request-1")).toBe(inboundId(root));
  expect(await requestOwner(storage, recovered, "request-2")).toBeUndefined();
});

test("reset after admission suppresses the old response and gives follow-ups a fresh session", async () => {
  const { storage, drain, submitted, posts, finish } = await setup();
  await acceptInbound(storage, root);
  await drain();
  await drain();
  finish(0);
  await writeBinding(storage, { ...binding, generation: 2 });
  await drain();
  expect(posts).toHaveLength(0);
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("skipped");
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect(submitted[1]?.target).toMatchObject({ kind: "new" });
  expect((await readInbound(storage, inboundId(reply))).value?.priorSessionId).toBe("session-1");
});

test.each([
  "final",
  "multipart",
  "stream",
] as const)("an operator can confirm an uncertain %s reply and the conversation settles without resending", async (mode) => {
  const { storage, drain, finish, submitted, transport } = await setup();
  await writeBinding(storage, mode === "final" ? binding : { ...binding, replyMode: mode });
  const attempts: string[] = [];
  const messageId = "1710000010.123456";
  transport.post = async () => {
    attempts.push("post");
    return { kind: "uncertain" };
  };
  transport.stream = async ({ action }) => {
    attempts.push(action.kind);
    return action.kind === "start" ? { kind: "uncertain" } : { kind: "delivered", messageId };
  };
  await acceptInbound(storage, root);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("uncertain");
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect(submitted).toHaveLength(1);
  const { records } = await listDeliveries(storage);
  expect(records).toHaveLength(1);
  const { id, revision } = records[0]!.fields;
  await resolveDelivery(deliveryJournal(storage), String(id), Number(revision), { kind: "confirm", messageId });
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({ status: "completed" });
  expect((await readInbound(storage, inboundId(root))).value?.diagnostic).toBeUndefined();
  expect(attempts).toEqual(mode === "stream" ? ["start", "stop"] : ["post"]);
});

test.each([
  "multipart",
  "stream",
] as const)("a confirmed %s reply finishes after the transcript loses the answer", async (mode) => {
  const { storage, ctx, drain, finish, posts, transport } = await setup();
  await writeBinding(storage, { ...binding, replyMode: mode });
  const { messages } = await ctx.sessions.getConversation("session-1");
  const answer = `${"a".repeat(3000)}\n\n${"b".repeat(100)}`;
  messages[0]!.parts = [{ type: "text", text: answer }];
  const messageId = "1710000010.123456";
  const steps: string[] = [];
  transport.post = async ({ target, text }) => {
    posts.push({ target, text });
    return posts.length === 1 ? { kind: "uncertain" } : { kind: "delivered", messageId };
  };
  transport.stream = async ({ action }) => {
    steps.push("text" in action ? `${action.kind} ${action.text.length}` : action.kind);
    return action.kind === "start" ? { kind: "uncertain" } : { kind: "delivered", messageId };
  };
  await acceptInbound(storage, root);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("uncertain");
  messages.length = 0;
  const { records } = await listDeliveries(storage);
  expect(records).toHaveLength(1);
  const { id, revision } = records[0]!.fields;
  await resolveDelivery(deliveryJournal(storage), String(id), Number(revision), { kind: "confirm", messageId });
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({ status: "completed" });
  if (mode === "multipart") expect(posts.map(({ text }) => text)).toEqual(["a".repeat(3000), `\n\n${"b".repeat(100)}`]);
  else expect(steps).toEqual(["start 3000", "append 102", "stop"]);
});

test("a retired binding releases queued replies while preserving an uncertain post", async () => {
  const { storage, drain, finish, transport } = await setup();
  transport.post = async () => ({ kind: "uncertain" });
  await acceptInbound(storage, root);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  const followers = Array.from({ length: 99 }, (_, index) => ({
    ...reply,
    messageTs: `${1710000001 + index}.000001`,
  }));
  for (const follower of followers) expect(await acceptInbound(storage, follower)).toBe("persisted");
  await writeBinding(storage, { ...binding, generation: 2 });
  await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("uncertain");
  for (const follower of followers) {
    expect((await readInbound(storage, inboundId(follower))).value?.status).toBe("skipped");
  }
  const newRoot = { ...root, messageTs: "1710000101.000001", threadTs: "1710000101.000001" };
  expect(await acceptInbound(storage, newRoot)).toBe("persisted");
});

test("a lost response still recovers the admitted session when audience lookup is unavailable", async () => {
  const { storage, drain, submitted, posts, transport } = await setup();
  await acceptInbound(storage, root);
  await drain();
  await drain();
  transport.audience = async () => false;
  await drain();
  expect(submitted).toHaveLength(1);
  expect(posts).toHaveLength(0);
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({
    status: "submitted",
    sessionId: "session-1",
  });
});

test("a conversation whose audience changed after persistence never starts a session", async () => {
  const { storage, drain, submitted, posts, transport } = await setup();
  await acceptInbound(storage, root);
  transport.audience = async () => false;
  await drain();
  await drain();
  expect(submitted).toHaveLength(0);
  expect(posts).toHaveLength(0);
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({
    status: "skipped",
    diagnostic: "audience_unavailable",
  });
});

test.each([
  false,
  true,
])("recovers durable Agent admission and rechecks reply permission (revoked: %s)", async (revoke) => {
  const { storage, ctx, transport, posts } = await setup();
  const agentId = "agent-a";
  const revision = "approved";
  const task = { ...root, text: "\uFEFF  External task\r\nwith space.  " };
  const audiencePartition = Bun.CryptoHasher.hash(
    "sha256",
    JSON.stringify([agentId, revision, root.appId, root.teamId, root.channelId, root.threadTs, 1]),
    "hex",
  );

  let saved: (SessionSubmissionReceipt & { audiencePartition: string }) | null = null;
  let attempts = 0;
  let checkingWritePermission = false;
  const post = transport.post;
  transport.post = async (input) => {
    checkingWritePermission = true;
    return (await input.authorize?.()) ? post(input) : { kind: "accessDenied" };
  };
  await writeBinding(storage, { ...binding, agentTarget: { agentId, revision } });
  await acceptInbound(storage, task);
  const agent = {
    ...ctx,
    commands: {
      ...ctx.commands,
      execute: (async (command, input) => {
        if (command.id === "external-start") {
          attempts++;
          expect(input.params).toMatchObject({ prompt: `${planOpening}${task.text}` });
          saved = {
            key: "external-key",
            sessionId: "native-session",
            requestId: "external-request",
            projectId: ctx.projectId,
            deviceId: "device-a",
            status: "completed",
            assistantMessageIds: ["first"],
            audiencePartition,
          };
          return {
            ok: false,
            status: "error",
            code: "handler_threw",
            reason: "Connection closed",
            error: { message: "Connection closed" },
          };
        }
        expect(command.id).toBe("external-receipt");
        if (revoke && checkingWritePermission) {
          await writeBinding(storage, { ...binding, enabled: false, generation: 2 });
        }
        return {
          ok: true,
          status: "success",
          value: { contractVersion: 1, runId: "external-key", status: saved ? "submitted" : "queued", target: saved },
        };
      }) as CommandContext["commands"]["execute"],
    },
  };
  const drain = () => drainInbound(agent, running, transport, async () => true);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(task))).value?.status).toBe("submitting");
  await drain();
  await drain();
  expect(attempts).toBe(1);
  expect(posts).toHaveLength(revoke ? 0 : 1);
  expect((await readInbound(storage, inboundId(task))).value?.status).toBe(revoke ? "failed" : "completed");
});

test.each([
  "extension_runtime_generation_stale",
  "extension_runtime_load_failed",
])("a reloading host (%s) pauses the pass and keeps every message pending", async (code) => {
  const { storage, ctx, transport } = await setup();
  let calls = 0;
  const agent = {
    ...ctx,
    commands: {
      ...ctx.commands,
      execute: (async () => {
        calls++;
        const error = { name: "Error", message: "Extension runtime is reloading", code };
        return { ok: false, status: "error", code: "handler_threw", reason: error.message, error };
      }) as unknown as CommandContext["commands"]["execute"],
    },
  };
  const drain = () => drainInbound(agent, running, transport, async () => true);
  const other = { ...root, eventId: "Ev200", messageTs: "1710000002.000001", threadTs: "1710000002.000001" };
  const read = async () => [
    (await readInbound(storage, inboundId(root))).value,
    (await readInbound(storage, inboundId(other))).value,
  ];
  await writeBinding(storage, { ...binding, agentTarget: { agentId: "agent-a", revision: "approved" } });
  await acceptInbound(storage, root);
  await acceptInbound(storage, other);
  // The first pass only moves both messages from queued to submitting.
  await drain();
  calls = 0;
  const before = await read();
  // False lets the worker back off instead of polling again in half a second.
  expect(await drain()).toBe(false);
  expect(calls).toBe(1);
  expect(await read()).toEqual(before);
});

test("disabling a binding fences a request that has reached host admission", async () => {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const { storage, drain, submitted } = await setup(async (input) => {
    expect(input.precondition?.revision).toBeTruthy();
    entered.resolve();
    await resume.promise;
  });
  await acceptInbound(storage, root);
  await drain();
  const admission = drain();
  try {
    await entered.promise;
    await writeBinding(storage, { ...binding, generation: 2, enabled: false });
  } finally {
    resume.resolve();
    await admission;
  }
  expect(submitted).toHaveLength(0);
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({
    status: "skipped",
    diagnostic: "binding_changed",
  });
});

test("a confirmed host refusal fails the event and lets its thread advance", async () => {
  let attempts = 0;
  const { storage, drain, submitted } = await setup(() => {
    if (++attempts === 1) throw refused("The configured harness is unavailable.");
  });
  await acceptInbound(storage, root);
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value).toMatchObject({
    status: "failed",
    diagnostic: "admission_refused",
  });
  await drain();
  await drain();
  expect(attempts).toBe(2);
  expect(submitted).toHaveLength(1);
  expect(submitted[0]?.target.kind).toBe("new");
});

test.each([
  {
    outcome: "missing agent target",
    status: "failed",
    diagnostic: "target_unavailable",
    english: "available on this device",
    french: "disponible sur cet appareil",
  },
  {
    outcome: "unsupported native instructions",
    status: "failed",
    diagnostic: "admission_refused",
    english: "supports session-specific instructions",
    french: "prend en charge les instructions propres à la session",
  },
  {
    outcome: "agent off",
    status: "skipped",
    diagnostic: "agent_off",
    english: "Turn it on",
    french: "Activez-le",
  },
])("shows a safe localized conversation problem for $outcome without posting to Slack", async (scenario) => {
  const { storage, ctx, transport, posts } = await setup();
  const privateReason = "Synthetic private host error at /fixture/private/native-context";
  await writeBinding(storage, { ...binding, agentTarget: { agentId: "project-agent", revision: "approved" } });
  await acceptInbound(storage, root);
  const agent: CommandContext = {
    ...ctx,
    commands: {
      ...ctx.commands,
      execute: (async (command) => {
        if (scenario.diagnostic === "target_unavailable") {
          return { ok: false, status: "error", code: "command_not_found", reason: privateReason };
        }
        if (command.id === "external-receipt") {
          return { ok: true, status: "success", value: { contractVersion: 1, status: "queued", target: null } };
        }
        if (scenario.diagnostic === "admission_refused") {
          return {
            ok: false,
            status: "error",
            code: "handler_threw",
            reason: privateReason,
            error: { name: "SessionCreateRefused", message: privateReason },
          };
        }
        return { ok: true, status: "success", value: { contractVersion: 1, status: "skipped", target: null } };
      }) as CommandContext["commands"]["execute"],
    },
  };
  await drainInbound(agent, running, transport, async () => true);
  await drainInbound(agent, running, transport, async () => true);
  const stored = (await readInbound(storage, inboundId(root))).value;
  expect(stored?.status).toBe(scenario.status);
  expect(stored?.diagnostic).toBe(scenario.diagnostic);
  expect(posts).toHaveLength(0);

  for (const [locale, guidance] of [
    ["en-GB", scenario.english],
    ["fr-CA", scenario.french],
  ] as const) {
    const { items } = await conversations.run(ctx, { locale });
    expect(items[0]).toMatchObject({ diagnostic: expect.stringContaining(guidance) });
    expect(JSON.stringify(items)).not.toContain(privateReason);
  }
});

test.each([
  "single",
  "multipart",
  "stream",
] as const)("a quiet follow-up stays in session without posting and a later question gets an answer (%s)", async (replyMode) => {
  const { storage, ctx, drain, submitted, posts, finish, transport } = await setup();
  if (replyMode !== "single") await writeBinding(storage, { ...binding, replyMode });
  const tag = { ...reply, kind: "app_mention" as const, text: "<@U999> help" };
  const thanks = { ...reply, messageTs: "1710000002.000001", eventId: "Ev125", text: "Thanks!" };
  const question = { ...reply, messageTs: "1710000003.000001", eventId: "Ev126", text: "And next?" };
  const turns = [tag, thanks, question];
  for (const turn of turns) expect(await acceptInbound(storage, turn)).toBe("persisted");
  const { messages } = await ctx.sessions.getConversation("session-1");
  messages.push({ id: "trailing", role: "assistant", parts: [{ type: "reasoning", text: "private" }] });
  for (const [index, turn] of turns.entries()) {
    await drain();
    await drain();
    expect(submitted[index]?.target).toEqual(
      index ? { kind: "existing", sessionId: "session-1" } : expect.objectContaining({ kind: "new" }),
    );
    if (index) expect(submitted[index]?.prompt).toContain("NO_SLACK_REPLY");
    expect(submitted[index]?.prompt).toEndWith(turn.text);
    finish(index, ["first", "trailing"]);
    messages[0]!.parts = [{ type: "text", text: index === 1 ? "NO_SLACK_REPLY" : "Answer" }];
    if (index === 1 && replyMode === "stream")
      transport.stream = async () => {
        throw new Error("unexpected stream");
      };
    await drain({ ...running, generation: 2, runId: "restarted" });
    await drain();
    delete transport.stream;
    expect((await readInbound(storage, inboundId(turn))).value?.status).toBe("completed");
  }
  expect(posts.map((p) => [p.target.threadTs, p.text])).toEqual([
    [root.threadTs, "Answer"],
    [root.threadTs, "Answer"],
  ]);
});

test.each([
  true,
  false,
])("a terminal tool followed by reasoning cannot leak progress (tool present: %s)", async (complete) => {
  const { storage, ctx, drain, finish, posts } = await setup();
  await acceptInbound(storage, root);
  await drain();
  await drain();
  const { messages } = await ctx.sessions.getConversation("session-1");
  messages.push(
    { id: "tool", role: "assistant", parts: [{ type: "tool", tool: "sample" }] },
    { id: "trailing", role: "assistant", parts: [{ type: "reasoning", text: "private" }] },
  );
  if (!complete) messages.splice(-2, 1);
  finish(0, ["first", "tool", "trailing"]);
  await drain();
  await drain();
  expect(posts).toHaveLength(0);
  expect((await readInbound(storage, inboundId(root))).value?.diagnostic).toBe("missing_reply");
});

test.each(["reply", "skip", "fail"])("only new authorized messages arm acknowledgement until %s", async (outcome) => {
  const { storage, ctx, transport, finish, posts } = await setup(() => {
    if (outcome === "fail") throw refused("Unavailable");
  });
  const calls: string[] = [];
  const accept = (message: SlackMessage) => acceptInbound(storage, message);
  const worker = {
    ...ctx,
    startWorking: () => calls.push("add"),
    clearReaction: (event: { messageTs: string }) => calls.push(`remove ${event.messageTs}`),
  };
  const drain = () => drainInbound(worker, running, transport, async () => true);
  expect(await accept({ ...root, senderId: "U456" })).toBe("ignored");
  expect(await accept({ ...root, kind: "message" })).toBe("ignored");
  expect(calls).toEqual([]);
  expect(await accept(root)).toBe("persisted");
  expect(await accept({ ...root, eventId: "Ev999" })).toBe("persisted");
  expect(calls).toEqual([]);
  if (outcome === "skip") await writeBinding(storage, { ...binding, enabled: false });
  await drain();
  await drain();
  if (outcome === "reply") {
    expect(calls).toEqual(["add"]);
    finish(0);
    await drain();
    await drain();
  }
  expect(calls).toEqual([...(outcome === "skip" ? [] : ["add"]), `remove ${root.messageTs}`]);
  expect(posts).toHaveLength(outcome === "reply" ? 1 : 0);
});

test("eyes stay until Slack accepts the first stream chunk and clear before stop", async () => {
  const { storage, ctx, transport, finish } = await setup();
  await writeBinding(storage, { ...binding, replyMode: "stream" });
  const calls: string[] = [];
  const reactions = gatewayReactions(running, async () => calls.push("remove"));
  const worker = { ...ctx, startWorking: () => calls.push("add"), clearReaction: reactions.remove };
  transport.stream = async ({ action }) => {
    calls.push(action.kind);
    return { kind: "delivered", messageId: "1710000010.123456" };
  };
  await acceptInbound(storage, root);
  const drain = () => drainInbound(worker, running, transport, async () => true);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  expect(calls.slice(0, 4)).toEqual(["add", "start", "remove", "stop"]);
});

test("multipart clears eyes after the first post while the second waits for retry", async () => {
  const { storage, ctx, transport, finish } = await setup();
  await writeBinding(storage, { ...binding, replyMode: "multipart" });
  const { messages } = await ctx.sessions.getConversation("session-1");
  messages[0]!.parts = [{ type: "text", text: "a".repeat(4000) }];
  const calls: string[] = [];
  const reactions = gatewayReactions(running, async () => calls.push("remove"));
  const worker = { ...ctx, startWorking: () => calls.push("add"), clearReaction: reactions.remove };
  transport.post = async () => {
    calls.push("post");
    if (calls.length === 4) return { kind: "rateLimited", retryAfterMs: 2000 };
    return { kind: "delivered", messageId: "1710000010.123456" };
  };
  await acceptInbound(storage, root);
  const drain = () => drainInbound(worker, running, transport, async () => true);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  expect(calls).toEqual(["add", "post", "remove", "post"]);
  const recovered: string[] = [];
  await recoverReaction(
    storage,
    running,
    root.appId,
    {
      ...running,
      version: 1,
      kind: "checkReaction",
      channelId: root.channelId,
      messageTs: root.messageTs,
      botUserId: root.botUserId,
    },
    (event) => recovered.push(event.id),
  );
  expect(recovered).toEqual([inboundId(root)]);
  try {
    setSystemTime(Date.now() + 3000);
    await drain();
    expect(calls.slice(0, 5)).toEqual(["add", "post", "remove", "post", "post"]);
    expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
  } finally {
    setSystemTime();
  }
});

// Replies started before Channels rewrote Prompt Studio links were split without the rewrite.
const ticketLink = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=project-a";
const ticketPath = `/projects/project-a/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticketLink)}`;

test.each([
  "earlier",
  "link",
  "mismatched",
] as const)("a multipart reply started before an upgrade finishes its original split (%s)", async (staged) => {
  const { storage, ctx, transport, finish } = await setup();
  await writeBinding(storage, { ...binding, replyMode: "multipart" });
  // 3,000 characters with a ticket link, then a tail: two posts in the earlier split. The tail is
  // plain text, or holds another ticket link that must still open the ticket.
  const head = `Filed [PS-7](${ticketPath}). ${"a".repeat(3_000 - 16 - ticketPath.length)}`;
  const tail = staged === "link" ? ` Also [PS-8](${ticketPath.replace("PS-7", "PS-8")}).` : "a".repeat(51);
  const answer = `${head}${tail}`;
  const { messages } = await ctx.sessions.getConversation("session-1");
  messages[0]!.parts = [{ type: "text", text: answer }];
  const posts: string[] = [];
  transport.post = async ({ text }) => {
    posts.push(text);
    return { kind: "delivered", messageId: "1710000010.123456" };
  };
  await acceptInbound(storage, root);
  const drain = () => drainInbound(ctx, running, transport, async () => true);
  await drain();
  await drain();
  // The earlier version delivered the first of its two posts, with the link as written, then Channels
  // was upgraded.
  const event = (await readInbound(storage, inboundId(root))).value!;
  const earlier = planEarlierReplySegments(event.conversationId, "request-1", answer);
  expect(earlier.map(({ text }) => text)).toEqual([head, tail]);
  expect(planReplySegments(event.conversationId, "request-1", answer)[0]!.id).toBe(earlier[0]!.id);
  const first = staged === "mismatched" ? `${head.slice(0, -1)}!` : head;
  const delivery = await replyDelivery(ctx, event, earlier[0]!.id, first);
  const journal = deliveryJournal(storage);
  await journal.save(delivery, { ...delivery, revision: delivery.revision + 1, status: "delivered", receipt: "1.1" });
  finish(0);
  await drain();
  await drain();
  if (staged === "mismatched") {
    // A staged post that matches neither split never counts as the reply.
    expect(posts).toEqual([]);
    expect((await readInbound(storage, inboundId(root))).value).toMatchObject({
      status: "uncertain",
      diagnostic: "delivery_uncertain",
    });
    return;
  }
  // The rest of the earlier split is sent once, with its ticket link rewritten.
  expect(posts).toEqual([staged === "link" ? ` Also [PS-8](${ticketLink.replace("PS-7", "PS-8")}).` : tail]);
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
});

test.each([
  "normal",
  "rateLimited",
  "shared",
  "restart",
  "revoked",
])("accepted Slack request checks the live audience before eyes and admission (%s)", async (scenario) => {
  const controller = new AbortController();
  const shared = scenario === "shared";
  const calls: string[] = [];
  const removed = Promise.withResolvers<void>();
  const lookup = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const finishAdd = Promise.withResolvers<void>();
  let lookups = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test")
        return Response.json({ ok: true, team_id: root.teamId, user_id: root.botUserId });
      if (method === "/api/conversations.info") {
        lookup.resolve();
        await release.promise;
        if (++lookups > 3) return new Response("", { status: 429, headers: { "retry-after": "30" } });
        return Response.json({
          ok: true,
          channel: { id: root.channelId, is_ext_shared: false, is_pending_ext_shared: shared },
        });
      }
      if (method === "/api/assistant.threads.setStatus") {
        if (scenario === "rateLimited") return new Response("", { status: 429, headers: { "retry-after": "30" } });
        return Response.json({ ok: false, error: "missing_scope" });
      }
      if (method.startsWith("/api/reactions.")) {
        const fields = await request.formData();
        calls.push([method, fields.get("timestamp"), fields.get("name")].join(" "));
        if (method.endsWith("remove")) removed.resolve();
        else {
          started.resolve();
          await finishAdd.promise;
        }
      } else calls.push(method);
      return Response.json({ ok: true, ts: "1710000002.000003" });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-ack-"));
  try {
    const { storage, ctx, finish } = await setup(() => {
      calls.push("admission");
    });
    await writeBinding(storage, { ...binding, replyMode: "stream" });
    const transport = await openSlackOutbound({
      teamId: root.teamId,
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      const address = { teamId: running.teamId, generation: running.generation };
      const receive = receiveReactions(
        address,
        transport.botUserId,
        (...args) => {
          if (args[0] === "add") calls.push("dispatch");
          return transport.react(...args);
        },
        () => {},
      );
      const permissions = gatewayWritePermissions(address, (frame) => requests.receive([...gatewayStream()(frame)][0]));
      const requests = gatewayRequests(address, async (frame) => {
        const value = [...gatewayStream()(frame)][0];
        if (permissions.receive(value)) return;
        const receipt = await serveGatewayPost(address, transport, value, permissions.check);
        requests.receive(receipt);
      });
      const reactions = gatewayReactions(address, async (frame) => {
        const value = [...gatewayStream()(frame)][0];
        if (scenario !== "restart" || (value as { action: string }).action === "add") receive(value);
      });
      const tracker = gatewayStatus(
        address,
        async (data) => {
          for (const value of gatewayStream()(data)) status(value);
        },
        controller.signal,
      );
      const status = receiveStatus(
        address,
        transport.botUserId,
        transport.statusMarkers,
        transport.setStatus,
        (data) => {
          for (const frame of gatewayStream()(data)) tracker.fallback(frame, reactions.add);
        },
        controller.signal,
        { audience: transport.statusAudience },
      );
      const drain = () =>
        drainInbound({ ...ctx, ...tracker, clearReaction: reactions.remove }, running, requests, async () => true);
      expect(await acceptInbound(storage, root)).toBe("persisted");
      expect(await acceptInbound(storage, root)).toBe("persisted");
      await drain();
      const processing = drain();
      await lookup.promise;
      expect(calls).toEqual([]);
      if (scenario === "revoked") await writeBinding(storage, { ...binding, enabled: false });
      release.resolve();
      await processing;
      if (scenario === "revoked" || shared) {
        expect(calls).toEqual([]);
        expect(lookups).toBe(1);
        await drain();
        expect((await readInbound(storage, inboundId(root))).value?.diagnostic).toBe(
          shared ? "audience_unavailable" : "binding_changed",
        );
        return;
      }
      await started.promise;
      expect(calls).toContain("dispatch");
      expect(calls).toContain("admission");
      expect(lookups).toBe(1);
      finish(0);
      await drain();
      await drain();
      expect(calls).toContain("/api/chat.startStream");
      // Admission, startStream and stopStream each check once.
      expect(lookups).toBe(3);
      await started.promise;
      finishAdd.resolve();
      if (scenario === "restart") {
        expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
        const recovered = gatewayReactions(
          { teamId: running.teamId, generation: running.generation },
          async (frame) => {
            for (const value of gatewayStream()(frame)) receive(value);
          },
        );
        await transport.recoverReactions((channelId, messageTs) => {
          void recoverReaction(
            storage,
            running,
            root.appId,
            { ...running, version: 1, kind: "checkReaction", channelId, messageTs, botUserId: root.botUserId },
            recovered.remove,
          );
        });
      }
      await removed.promise;
      // The marker lookup and Slack reply run independently.
      expect(calls.filter((call) => call.startsWith("/api/reactions."))).toEqual([
        `/api/reactions.add ${root.messageTs} eyes`,
        `/api/reactions.remove ${root.messageTs} eyes`,
      ]);
    } finally {
      controller.abort();
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("the first restart pass restores a lost admission and a follow-up waiting behind uncertainty", async () => {
  const { storage, ctx, transport, finish, drain } = await setup();
  await acceptInbound(storage, root);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("submitting");
  const restored = async () => {
    const frames: unknown[] = [];
    const tracker = gatewayStatus(running, async (data) => frames.push(...gatewayStream()(data)), ctx.signal);
    await drainInbound({ ...ctx, ...tracker }, running, transport, async () => true);
    return frames;
  };
  expect(await restored()).toMatchObject([{ working: true, verify: true, messageTs: root.messageTs }, { ready: true }]);
  transport.post = async () => ({ kind: "uncertain" });
  finish(0);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("uncertain");
  await acceptInbound(storage, reply);
  expect(await restored()).toMatchObject([
    { working: true, verify: true, messageTs: reply.messageTs },
    { ready: true },
  ]);
  expect((await readInbound(storage, inboundId(reply))).value?.status).toBe("queued");
});

test("a stalled acknowledgement cannot hold the audience receipt or admission", async () => {
  const { storage, ctx, transport, submitted } = await setup();
  const stall = Promise.withResolvers<void>();
  const address = { teamId: running.teamId, generation: running.generation };
  const permissions = gatewayWritePermissions(address, (frame) => requests.receive([...gatewayStream()(frame)][0]));
  const requests = gatewayRequests(address, async (frame) => {
    const value = [...gatewayStream()(frame)][0];
    if (permissions.receive(value)) return;
    requests.receive(await serveGatewayPost(address, transport, value, permissions.check));
  });
  transport.audience = async () => true;
  let dispatched = false;
  const reactions = gatewayReactions(address, () => {
    dispatched = true;
    return stall.promise;
  });
  const drain = () =>
    drainInbound(
      { ...ctx, startWorking: reactions.add, clearReaction: reactions.remove },
      running,
      requests,
      async () => true,
    );
  await acceptInbound(storage, root);
  await drain();
  const commit = storage.records.commitIfCurrent.bind(storage.records);
  storage.records.commitIfCurrent = async (input) => {
    if (
      input.edits.some(
        (edit) =>
          edit.recordId === storage.records.id(`ingress/${inboundId(root)}`) &&
          (edit.replace as { status?: string })?.status === "submitting",
      )
    )
      await stall.promise;
    return commit(input);
  };
  try {
    await drain();
    expect(dispatched).toBe(true);
    expect(submitted).toHaveLength(1);
  } finally {
    stall.resolve();
  }
});

test("status denial after a file retry acknowledges both queued messages once across restarts", async () => {
  const { storage, ctx, transport } = await setup();
  transport.audience = async () => true;
  transport.slackFile = async () => ({ kind: "retry" });
  const calls: string[] = [];
  const acknowledged = Promise.withResolvers<void>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test")
        return Response.json({ ok: true, user_id: root.botUserId, team_id: root.teamId });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: root.channelId, is_ext_shared: false } });
      if (method === "/api/assistant.threads.setStatus") return Response.json({ ok: false, error: "missing_scope" });
      if (method === "/api/reactions.add") {
        calls.push(String((await request.formData()).get("timestamp")));
        if (calls.length === 2) acknowledged.resolve();
      }
      return Response.json({ ok: true });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-file-status-"));
  const slack = await openSlackOutbound({
    stateRoot,
    token: "xoxb-fake-for-loopback-only",
    apiUrl: new URL("api/", server.url).href,
    teamId: root.teamId,
  });
  const restart = () => {
    const controller = new AbortController();
    const reaction = receiveReactions(running, slack.botUserId, slack.react, () => {});
    const write = async (data: Uint8Array) => {
      for (const value of gatewayStream()(data)) if (!reaction(value)) receive(value);
    };
    const tracker = gatewayStatus(running, write, controller.signal);
    const reactions = gatewayReactions(running, write, controller.signal);
    const fallback = Promise.withResolvers<void>();
    const receive = receiveStatus(
      running,
      slack.botUserId,
      slack.statusMarkers,
      slack.setStatus,
      (data) => {
        for (const frame of gatewayStream()(data)) tracker.fallback(frame, reactions.add);
        fallback.resolve();
      },
      controller.signal,
      { audience: slack.statusAudience },
    );
    const drain = () =>
      drainInbound({ ...ctx, ...tracker, clearReaction: reactions.remove }, running, transport, async () => true);
    return { controller, drain, fallback };
  };
  let gateway = restart();
  try {
    await acceptInbound(storage, { ...root, files: [{ id: "F001" }] });
    await drainInbound(ctx, running, transport, async () => true);
    await drainInbound(ctx, running, transport, async () => true);
    expect((await readInbound(storage, inboundId(root))).value?.fileRetry).toBeDefined();
    await acceptInbound(storage, reply);
    await gateway.drain();
    await acknowledged.promise;
    gateway.controller.abort();
    gateway = restart();
    await gateway.drain();
    await gateway.fallback.promise;
    await gateway.drain();
    expect(calls.sort()).toEqual([root.messageTs, reply.messageTs]);
  } finally {
    gateway.controller.abort();
    await slack.close();
    server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});
test.each([
  "completed",
  "disabled",
  "files",
  "multipart",
  "stream",
])("selected session accepts only its exact request’s reply (%s)", async (result) => {
  const { storage, ctx, transport, submitted, finish, posts } = await setup();
  const reactions: string[] = [];
  const worker = { ...ctx, startWorking: () => reactions.push("add"), clearReaction: () => reactions.push("remove") };
  const drain = () => drainInbound(worker, running, transport, async () => true);
  const { harness: _, ...rest } = binding;
  const replyMode = result === "multipart" || result === "stream" ? result : undefined;
  await writeBinding(storage, { ...rest, sessionId: "chosen", ...(replyMode ? { replyMode } : {}) });
  await writeConnection(storage, (await readConnection(storage)).record, running);
  ctx.sessions.get = async () =>
    ({ ...(await ctx.sessions.getConversation("chosen")).session, id: "chosen" }) as NonNullable<
      Awaited<ReturnType<typeof ctx.sessions.get>>
    >;
  await acceptInbound(storage, root);
  for (let n = 0; n < 3; n++) await drain();
  expect(reactions).toEqual(["add"]);
  expect(submitted[0]?.target).toEqual({ kind: "existing", sessionId: "chosen" });
  const caller = (requestId: string) =>
    makeCommandContext({
      storage,
      params: {},
      overrides: {
        projectId: ctx.projectId,
        sessions: ctx.sessions,
        account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
        invocation: {
          ...ctx.invocation,
          authority: {
            version: 1,
            projectId: ctx.projectId,
            deviceId: running.deviceId,
            subject: { kind: "session-request", sessionId: "chosen", requestId, deviceId: running.deviceId },
          },
        },
      },
    });
  await expect(channelCommands.reply.run(caller("other"), { message: "wrong" })).rejects.toThrow();
  if (result === "files" || replyMode) {
    const request = caller("request-1");
    const bytes = Buffer.from("89504e470d0a1a0a", "hex");
    const dir = mkdtempSync(join(tmpdir(), "slack-reply-"));
    const mount = createWorkspaceFilesMount(dir);
    const pdf = Buffer.from("%PDF-1.7\n%\xff\x00", "latin1");
    const extra = process.platform === "win32" ? "z[1].png" : "z?.png";
    const closed = join(dir, "shots", "unrelated", "closed");
    mkdirSync(closed, { recursive: true });
    let reads = 0;
    const input = {
      ...request,
      workspaceId: binding.workspaceId,
      workspaceFiles: {
        ...mount,
        readBytes: async (path: string) => {
          reads++;
          return mount.readBytes(path);
        },
      },
      workspaces: {
        ...request.workspaces,
        listFiles: async () => {
          const entries = await mount.listEntries("shots");
          return {
            workspace_id: binding.workspaceId,
            path: "shots",
            entries: entries.slice(0, 500),
            truncated: entries.length > 500,
          };
        },
        readFile: async (id: string, path: string) => {
          const file = await mount.readFile(path, 1024 * 1024);
          // Match the host reader, which attempts to decode non-images after the size check.
          if (path.endsWith(".pdf") && file.bytes.includes(0))
            throw new Error(`Workspace file is not supported text: ${path}`);
          return {
            workspace_id: id,
            path,
            file_name: extra,
            encoding: "base64" as const,
            editable: false,
            size: file.size,
            data_url: `data:image/png;base64,${Buffer.from(file.bytes).toString("base64")}`,
          };
        },
      },
    };
    const stage = async () => {
      try {
        writeFileSync(join(dir, "shots", "screen.png"), bytes);
        writeFileSync(join(dir, "shots", extra), bytes);
        writeFileSync(join(dir, "shots", "z-report.pdf"), pdf);
        if (!replyMode) {
          writeFileSync(join(dir, "shots", "large.png"), Buffer.alloc(11000000));
          await expect(channelCommands.reply.run(input, { files: ["shots/large.png"] })).rejects.toThrow();
          expect(reads).toBe(0);
          for (let i = 0; i < 500; i++) writeFileSync(join(dir, "shots", `t${i}`), "");
          if (process.platform !== "win32") chmodSync(closed, 0);
        }
        await expect(channelCommands.reply.run(input, { files: ["../private.png"] })).rejects.toThrow();
        return await channelCommands.reply.run(input, {
          files: ["shots/screen.png", `shots/${extra}`, "shots/z-report.pdf"],
        });
      } finally {
        if (process.platform !== "win32") chmodSync(closed, 0o700);
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const queued = await stage();
    bytes.fill(0);
    const finalText = replyMode ? `[Report](pstdio://extension-resource/report/123) ${"a".repeat(3500)}` : "Final text";
    const conversation = await ctx.sessions.getConversation("chosen");
    conversation.messages[0]!.parts = [{ type: "text", text: finalText }];
    let limited = true;
    transport.post = async ({ target, text, files }) => {
      if (limited) {
        limited = false;
        return { kind: "rateLimited", retryAfterMs: 1 };
      }
      posts.push({ target, text, files });
      return { kind: "delivered", messageId: files ? "F123" : "1710000010.123456" };
    };
    finish(0);
    await drain();
    await drain();
    expect((await deliveryJournal(storage).read(queued.id))?.error).toBe("rate_limited");
    setSystemTime(new Date(Date.now() + 5000));
    try {
      await drain();
      await drain();
    } finally {
      setSystemTime();
    }
    expect(posts).toHaveLength(replyMode ? 2 : 1);
    expect((await deliveryJournal(storage).read(queued.id))?.receipt).toBe("F123");
    expect(posts[0]?.files).toEqual([
      ...["screen.png", extra].map((name) => ({
        name,
        data: Buffer.from("89504e470d0a1a0a", "hex").toString("base64"),
      })),
      { name: "z-report.pdf", data: pdf.toString("base64") },
    ]);
    expect(posts[1]?.files).toBeUndefined();
    expect(posts.map((p) => p.text).join("")).toBe(finalText.replace("pstdio:", "pst:"));
    expect((await readInbound(storage, inboundId(root))).value?.status).toBe("completed");
    expect((await readInbound(storage, inboundId(root))).record.asset).toBeFalsy();
    return;
  }
  const answer = () => channelCommands.reply.run(caller("request-1"), { message: "\uFEFFJust this reply" });
  expect(await answer()).toMatchObject({ status: "pending" });
  await answer();
  expect((await listDeliveries(storage)).records).toHaveLength(0);
  if (result === "disabled") {
    await writeBinding(storage, { ...binding, enabled: false });
    await drain();
    const item = await readInbound(storage, inboundId(root));
    expect(item.value?.status).toBe("skipped");
    expect(item.record.asset).toBeFalsy();
    expect(reactions).toEqual(["add", "remove"]);
    expect((await listDeliveries(storage)).records).toHaveLength(0);
    expect(posts).toHaveLength(0);
    return;
  }
  finish(0);
  await drain();
  await drain();
  expect(posts.map((p) => [p.target.threadTs, p.text])).toEqual([[root.threadTs, "Just this reply"]]);
  expect(reactions).toEqual(["add", "remove"]);
  expect((await readInbound(storage, inboundId(root))).record.asset).toBeFalsy();
  await expect(answer()).rejects.toThrow();
  for (const message of [
    reply,
    { ...root, eventId: "EvOther", messageTs: "1710000009.000001", threadTs: "1710000009.000001" },
  ]) {
    await acceptInbound(storage, message);
    await drain();
    await drain();
  }
  expect(submitted.slice(1).map((s) => s.target)).toEqual(Array(2).fill({ kind: "existing", sessionId: "chosen" }));
});
test("mentions only ignores replies without another mention", async () => {
  const { storage } = await setup();
  await writeBinding(storage, { ...binding, mentionsOnly: true });
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(await acceptInbound(storage, reply)).toBe("ignored");
  expect(await acceptInbound(storage, { ...reply, kind: "app_mention" })).toBe("persisted");
});

test.each(["recover", "shutdown"])("reaction recovery handles a transient inbox read failure (%s)", async (mode) => {
  const { storage, drain, finish } = await setup();
  await acceptInbound(storage, root);
  await drain();
  await drain();
  finish(0);
  await drain();
  await drain();
  const controller = new AbortController();
  const read = storage.records.read.bind(storage.records);
  let attempts = 0;
  let warnings = 0;
  const removed: string[] = [];
  storage.records.read = async (id) => {
    if (++attempts === 1) throw new Error("temporary inbox read failure");
    return read(id);
  };
  await recoverReaction(
    storage,
    running,
    root.appId,
    {
      ...running,
      version: 1,
      kind: "checkReaction",
      channelId: root.channelId,
      messageTs: root.messageTs,
      botUserId: root.botUserId,
    },
    (event) => removed.push(event.id),
    controller.signal,
    () => {
      warnings++;
      if (mode === "shutdown") controller.abort();
    },
  );
  expect(warnings).toBe(1);
  expect(attempts).toBe(mode === "recover" ? 2 : 1);
  expect(removed).toEqual(mode === "recover" ? [inboundId(root)] : []);
});

test("terminal cleanup retries a failed gateway frame", async () => {
  const { storage } = await setup();
  await acceptInbound(storage, root);
  const event = (await readInbound(storage, inboundId(root))).value!;
  const sent = Promise.withResolvers<void>();
  let writes = 0;
  const controller = new AbortController();
  const reactions = gatewayReactions(
    running,
    async () => {
      if (++writes === 1) throw new Error("temporary failure");
      sent.resolve();
    },
    controller.signal,
  );
  try {
    reactions.remove(event);
    await sent.promise;
    expect(writes).toBe(2);
  } finally {
    controller.abort();
  }
});

for (const mode of ["ordinary", "multipart", "stream"] as const) {
  test.each([
    "delivered",
    "rejected",
    "accessDenied",
    "uncertain",
    "exception",
    "rateLimited",
    "authorizationPending",
  ] as const)(`${mode} handles %s before saving its receipt`, async (kind) => {
    const { storage, ctx, transport, finish } = await setup();
    if (mode !== "ordinary") await writeBinding(storage, { ...binding, replyMode: mode });
    const calls: string[] = [];
    const worker = { ...ctx, startWorking: () => calls.push("add"), clearReaction: () => calls.push("remove") };
    const drain = () => drainInbound(worker, running, transport, async () => true);
    await acceptInbound(storage, root);
    await drain();
    await drain();
    finish(0);
    await drain();
    const retryable = kind === "rateLimited" || kind === "authorizationPending";
    const send = async () => {
      calls.push("post");
      if (kind === "exception") throw new Error("transport interrupted");
      return { kind, messageId: "1710000010.123456", retryAfterMs: 2000 };
    };
    if (mode === "stream") transport.stream = send;
    else transport.post = send;
    const commit = storage.records.commitIfCurrent.bind(storage.records);
    storage.records.commitIfCurrent = async (input) => {
      if (calls.includes("post")) {
        storage.records.commitIfCurrent = commit;
        calls.push("receipt");
        if (!retryable) throw new Error("temporary receipt failure");
      }
      return commit(input);
    };
    await drain();
    expect(calls).toEqual(["add", "post", ...(retryable ? [] : ["remove"]), "receipt"]);
    if (!retryable) {
      await drain();
      expect(calls.filter((call) => call === "post")).toHaveLength(1);
    }
  });
}

test.each([
  "completed",
  "cancelled",
  "failed",
  "skipped",
  "uncertain",
])("queued Slack status survives restart and clears on %s", async (outcome) => {
  const { storage, ctx, transport, finish, completed, submitted } = await setup();
  const calls: unknown[] = [];
  const restart = () => gatewayStatus(running, async (data) => calls.push(...gatewayStream()(data)), ctx.signal);
  let tracker = restart();
  transport.audience = async () => true;
  const drain = () => drainInbound({ ...ctx, ...tracker }, running, transport, async () => true);
  await acceptInbound(storage, root);
  await drain();
  await drain();
  await acceptInbound(storage, reply);
  await drain();
  expect(calls).toMatchObject([
    { ready: true },
    { working: true, messageTs: root.messageTs },
    { working: true, messageTs: reply.messageTs },
  ]);
  calls.length = 0;
  tracker = restart();
  finish(0);
  await drain();
  await drain();
  expect(calls).toMatchObject([
    { working: true, messageTs: root.messageTs },
    { working: true, messageTs: reply.messageTs },
    { ready: true },
    { working: false, messageTs: root.messageTs },
  ]);
  await drain();
  await drain();
  if (outcome === "skipped") await writeBinding(storage, { ...binding, enabled: false });
  else if (outcome === "failed" || outcome === "cancelled") {
    const key = submitted[1]!.key;
    completed.set(key, { ...completed.get(key)!, status: outcome });
  } else {
    if (outcome === "uncertain") transport.post = async () => ({ kind: "uncertain" });
    finish(1);
  }
  await drain();
  await drain();
  expect(calls).toHaveLength(6);
  expect(calls[4]).toMatchObject({ working: true, verify: false, messageTs: reply.messageTs });
  expect(calls.at(-1)).toMatchObject({ working: false, messageTs: reply.messageTs });
});

test("a fast Slack request sends the plan, queued thread post and final answer once in order", async () => {
  const { storage, drain, submitted, posts, finish, ctx, transport } = await setup();
  const { post, postAllowed } = await import("channels/src/post");
  const { dispatchDelivery } = await import("channels/src/delivery");
  const { readOutgoingPost } = await import("channels/src/store");
  await writeConnection(storage, (await readConnection(storage)).record, running);
  await acceptInbound(storage, root);
  for (let i = 0; i < 3; i++) await drain();
  expect(submitted[0]?.prompt).toContain(planOpening);
  const conversation = await ctx.sessions.getConversation("session-1");
  conversation.messages[0]!.parts.unshift({ type: "text", text: "Checking." });
  conversation.messages.unshift({
    id: "prompt",
    role: "user",
    parts: [{ type: "text", text: root.text }],
    sender: { type: "user", id: "slack", name: "Slack", requestId: "request-1" },
  });
  const subject = {
    kind: "session-request" as const,
    sessionId: "session-1",
    requestId: "request-1",
    deviceId: running.deviceId,
  };
  const task = {
    ...ctx,
    invocation: {
      ...ctx.invocation,
      authority: { version: 1 as const, projectId: ctx.projectId, deviceId: running.deviceId, subject },
    },
  };
  const queued = Promise.withResolvers<void>();
  task.events = {
    ...task.events,
    emit: async () => {
      queued.resolve();
      return { delivered: 0 };
    },
  };
  const pending = post.run(task, { message: "Skip this one?" });
  await queued.promise;
  const id = String((await listDeliveries(storage)).records[0]!.fields.id);
  const result = (await deliveryJournal(storage).read(id))!;
  expect(result.target.threadTs).toBe(root.threadTs);
  const dispatch = () =>
    dispatchDelivery({
      id: result.id,
      journal: deliveryJournal(storage),
      transport,
      authorize: (d) => postAllowed(ctx, d),
      loadText: (d) => readOutgoingPost(storage, d),
    });
  await drain();
  await dispatch();
  await expect(pending).resolves.toMatchObject({
    status: "delivered",
    receipt: "1710000010.123456",
    target: { threadTs: root.threadTs },
  });
  finish(0);
  await drain();
  await dispatch();
  await drain();
  await drain();
  expect(posts.map((p) => p.text)).toEqual(["Checking.", "Skip this one?", "Final text"]);
});

test.each([
  { text: "NO_SLACK_REPLY", outcome: "delivered", diagnostic: "missing_reply" },
  { text: "", outcome: "delivered", diagnostic: "missing_reply" },
  { text: "Answer", outcome: "rejected", diagnostic: "platform_rejected" },
  { text: "Answer", outcome: "uncertain", diagnostic: "delivery_abandoned" },
] as const)("a joined mention records the shared answer problem ($outcome, $text)", async ({
  text,
  outcome,
  diagnostic,
}) => {
  const fixture = await setup();
  const { storage, ctx, drain, finish, submitted, posts } = fixture;
  await acceptInbound(storage, root);
  for (let pass = 0; pass < 3; pass++) await drain();
  finish(0);
  for (let pass = 0; pass < 3; pass++) await drain();
  await acceptInbound(storage, reply);
  await drain();
  await drain();
  joinSteeredReplies({ ...fixture, submitted: submitted.slice(1) });
  const mention = {
    ...reply,
    kind: "app_mention" as const,
    text: "<@U999> what next?",
    eventId: "Ev125",
    messageTs: "1710000002.000001",
  };
  await acceptInbound(storage, mention);
  await drain();
  await drain();
  expect((await readInbound(storage, inboundId(mention))).value?.joinedId).toBe(inboundId(reply));
  const { messages } = await ctx.sessions.getConversation("session-1");
  messages[0]!.parts = [{ type: "text", text }];
  if (outcome !== "delivered") fixture.transport.post = async () => ({ kind: outcome });
  finish(1);
  finish(2);
  for (let pass = 0; pass < 5; pass++) await drain();
  if (outcome === "uncertain") {
    expect((await readInbound(storage, inboundId(mention))).value?.status).toBe("submitted");
    const { records } = await listDeliveries(storage);
    const { id, revision } = records.find(({ fields }) => fields.status === "uncertain")!.fields;
    await resolveDelivery(deliveryJournal(storage), String(id), Number(revision), { kind: "abandon" });
    for (let pass = 0; pass < 5; pass++) await drain();
  }
  expect(posts.map((p) => p.text)).toEqual(["Final text"]);
  expect((await readInbound(storage, inboundId(mention))).value).toMatchObject({
    status: "failed",
    diagnostic,
  });
});

import { readBinding } from "channels/src/inbound-store";
import { receive } from "channels/src/provider-intake";
import { providerSource } from "channels/src/provider-sources";
import { permit, providerTransport } from "channels/src/provider-worker";
import { describeConnection } from "channels/src/providers";

const providerFile = ({ fileId, maxBytes }: Extract<DeliveryRequest, { operation: "file" }>) => {
  if (fileId === "busy") return { kind: "retry" };
  if (fileId === "limited") return { kind: "rateLimited", retryAfterMs: 30000 };
  return {
    kind: "file",
    name: "file.txt",
    size: 1,
    mimeType: "text/plain",
    ...(maxBytes ? { data: "YQ==" } : {}),
  };
};

test.each([
  true,
  false,
])("plain provider routes opaque IDs through shared intake and one-use write checks (threads %s)", async (threads) => {
  const { ctx, storage, submitted, finish } = await setup();
  const provider = "example.mail";
  const teamId = "@example.mail/account:one";
  const channelId = "@example.mail/inbox/one";
  const connection = { ...running, teamId, inboundAppId: "bot@example.org", providerWorker: "mail-worker", threads };
  await writeConnection(storage, (await readConnection(storage, teamId)).record, connection);
  const authority = { version: 1 as const, projectId: ctx.projectId, deviceId: running.deviceId };
  const worker = (commandRef: string, runId: string) => ({
    ...ctx,
    invocation: {
      authority: {
        ...authority,
        subject: { kind: "automation" as const, deviceId: running.deviceId, commandRef, runId },
      },
    },
  });
  ctx.extensions = {
    list: async () =>
      ({
        extensions: [{ extensionId: provider, enabled: installed, status: "loaded", instanceUpdatedAt: "now" }],
      }) as never,
    install: async () => {},
  };
  const router = worker("pstdio.channels.command.supervise", running.runId!);
  const sender = worker("example.mail.command.gateway", "mail-worker");
  let installed = true;
  const sent: unknown[] = [];
  ctx.automation.get = async () => ({ status: "running" }) as never;
  ctx.commands.discover = async (contract) =>
    installed ? ([{ extensionId: provider, command: { id: contract.id, extensionId: provider } }] as never) : [];
  ctx.commands.execute = (async (ref, input) => {
    const request = (input?.params as { request: DeliveryRequest }).request;
    if (ref.id === "provider.describe.v1")
      return {
        ok: true,
        status: "success",
        value: {
          account: "account:one",
          appId: "bot@example.org",
          features: threads ? ["threads", "files", "audience"] : [],
          workerId: "mail-worker",
          health: "verified",
        },
      };
    if (ref.id !== "provider.deliver.v1") throw new Error("Unexpected command");
    if (request.operation === "audience") return { ok: true, status: "success", value: true };
    if (request.operation === "file") return { ok: true, status: "success", value: providerFile(request) };
    if (request.operation !== "post") throw new Error("Unexpected operation");
    if ((await permit.run(router, { id: request.id })) !== true)
      return { ok: true, status: "success", value: { kind: "accessDenied" } };
    expect(await permit.run(router, { id: request.id })).toBe(false);
    sent.push({ address: request.address, text: request.text });
    return { ok: true, status: "success", value: { kind: "delivered", messageId: "<receipt@one>" } };
  }) as typeof ctx.commands.execute;
  const owner = {
    ...ctx,
    invocation: { authority: { ...authority, subject: { kind: "human" as const, principalId: "owner" } } },
  };
  const source = { provider, conversation: "inbox/one", senderIds: "member@example.org", harnessId: "fake-harness" };
  await providerSource.run(owner, source);
  const request = {
    account: "account:one",
    appId: connection.inboundAppId,
    generation: 1,
    conversation: source.conversation,
    eventId: "id:one",
    sender: source.senderIds,
    text: "Check this.",
    mentioned: true,
    ...(threads ? { thread: "thread:one" } : {}),
  };
  await expect(receive.run(owner, { request })).rejects.toThrow();
  await expect(receive.run(worker("other.mail.command.gateway", "mail-worker"), { request })).rejects.toThrow();
  expect(await receive.run(sender, { request: { ...request, sender: "intruder" } })).toMatchObject({
    disposition: "ignored",
  });
  if (threads)
    expect(await receive.run(sender, { request: { ...request, thread: undefined } })).toMatchObject({
      disposition: "ignored",
    });
  const many = Array.from({ length: 11 }, (_, i) => ({ id: String(i) }));
  const overflow = { ...request, eventId: "many", files: many };
  expect(await receive.run(sender, { request: { ...overflow, files: [...many, many[10]] } })).toMatchObject({
    disposition: "ignored",
  });
  const first = await receive.run(sender, { request });
  expect(first).toMatchObject({ disposition: "persisted" });
  expect(await receive.run(sender, { request })).toEqual(first);
  expect(await receive.run(sender, { request: { ...request, text: "Changed" } })).toMatchObject({
    disposition: "ignored",
  });
  const api = await describeConnection(router, connection, "status");
  const { transport } = providerTransport(router, connection, api);
  if (threads) {
    const target = { teamId, channelId, generation: 1 };
    const file = { target, eventId: "file-event", maxBytes: 1 };
    expect(await transport.slackFile?.({ ...file, fileId: "busy" })).toEqual({ kind: "retry" });
    expect(await transport.slackFile?.({ ...file, fileId: "limited" })).toEqual({
      kind: "rateLimited",
      retryAfterMs: 30000,
    });
    expect(await transport.slackFile?.({ ...file, fileId: "opaque" })).toMatchObject({
      kind: "file",
      size: 1,
    });
  }
  const drain = () => drainInbound(router, connection, transport, async () => installed);
  await drain();
  await drain();
  await drain();
  expect(submitted).toHaveLength(1);
  finish(0);
  await drain();
  await drain();
  expect(sent).toEqual([
    {
      address: {
        account: request.account,
        conversation: request.conversation,
        thread: threads ? "thread:one" : undefined,
      },
      text: "Final text",
    },
  ]);
  const next = {
    ...request,
    eventId: "id:two",
    mentioned: false,
    ...(threads ? { text: "", files: [{ id: "file-1" }] } : {}),
  };
  expect(await receive.run(sender, { request: next })).toMatchObject({ disposition: "persisted" });
  await drain();
  await drain();
  expect(submitted[1]?.target).toMatchObject({ kind: "existing", sessionId: "session-1" });
  finish(1);
  installed = false;
  await expect(receive.run(sender, { request: next })).rejects.toThrow();
  await drain();
  installed = true;
  await providerSource.run(owner, { ...source, generation: 1 });
  expect((await readBinding(storage, channelId)).value?.generation).toBe(2);
  await drain();
  await drain();
  expect(sent).toHaveLength(1);
  expect(await receive.run(sender, { request: overflow })).toMatchObject({ disposition: "persisted" });
  many[10]!.id = "other";
  expect(await receive.run(sender, { request: overflow })).toMatchObject({ disposition: "ignored" });
});

import { gateways } from "channel-slack/src/gateway-process";
import { deliverSlack, describeSlack } from "channel-slack/src/provider";
import type { DeliveryRequest } from "channels/src/contracts";
import { slack } from "channels/src/providers";

test("the Slack provider and router check both workers and revoke an in-flight reply after the audience check", async () => {
  const { ctx, storage } = await setup();
  const connection = { ...running, providerWorker: "socket" };
  await writeConnection(storage, (await readConnection(storage)).record, connection);
  const account = running.teamId;
  const generation = running.generation;
  const authority = { version: 1 as const, projectId: ctx.projectId, deviceId: running.deviceId };
  const worker = (commandRef: string, runId: string) => ({
    ...ctx,
    invocation: {
      authority: {
        ...authority,
        subject: { kind: "automation" as const, deviceId: running.deviceId, commandRef, runId },
      },
    },
  });
  const router = worker("pstdio.channels.command.supervise", running.runId!);
  const sender = worker("pstdio.channel-slack.command.gateway", "socket");
  const payload = { request: { generation, account, appId: root.appId, message: root } };
  const calls: string[] = [];
  ctx.automation.get = async () => ({ status: "running" }) as never;
  const inventory = {
    list: async () =>
      ({ extensions: [{ extensionId: slack, status: "loaded", instanceUpdatedAt: "now", enabled: true }] }) as never,
    install: async () => {},
  };
  router.extensions = inventory;
  sender.extensions = inventory;
  ctx.commands.discover = async (contract) =>
    [{ extensionId: slack, command: { extensionId: slack, id: contract.id } }] as never;
  ctx.commands.execute = (async (ref, invocation) => {
    const input = invocation?.params as { request: object; id: string };
    if (ref.id === "permit-v1") return { ok: true, status: "success", value: await permit.run(router, input) };
    if (ref.id === "provider.describe.v1")
      return { ok: true, status: "success", value: await describeSlack.run(router, input) };
    if (ref.id === "provider.deliver.v1")
      return { ok: true, status: "success", value: await deliverSlack.run(router, input) };
    throw new Error("Unexpected call");
  }) as typeof ctx.commands.execute;
  let allowed = true;
  const transport = gatewayRequests({ teamId: account, generation }, async (frame) => {
    const [data] = [...gatewayStream()(frame)] as { kind: string; correlationId: string; permission?: boolean }[];
    const envelope = { version: 1, teamId: account, generation, correlationId: data!.correlationId };
    if (data!.kind === "post") {
      allowed = false;
      transport.receive({ ...envelope, kind: "checkWrite" });
    } else if (data!.kind === "writePermission") {
      if (data!.permission) calls.push("posted");
      transport.receive({ ...envelope, kind: "receipt", result: { kind: "accessDenied" } });
    }
  });
  const controller = new AbortController();
  expect((await describeConnection(router, connection, "status")).info.health).toBe("offline");
  gateways.set(ctx.projectId, {
    connection: {
      teamId: account,
      generation,
      inboundAppId: root.appId,
      router: running.runId!,
      workspaceId: running.workspaceId,
    },
    workerId: "socket",
    reactionTransport: transport,
    transport,
    renew: () => {},
    stop: () => {},
    working: gatewayStatus(running, async () => {}, controller.signal),
    reactions: gatewayReactions(running, async () => {}, controller.signal),
  });
  try {
    await expect(deliverSlack.run(sender, { request: {} })).rejects.toThrow();
    await expect(receive.run(router, payload)).rejects.toThrow();
    expect(await receive.run(sender, payload)).toEqual({ disposition: "persisted", receiptId: inboundId(root) });
    const api = await describeConnection(router, connection, "status");
    const adapter = providerTransport(router, connection, api);
    const files = [
      { name: "one.png", data: "YQ==" },
      { name: "two.txt", data: "Yg==" },
    ];
    const gatewayPost = transport.post;
    transport.post = async ({ files: uploads, authorize }) => {
      expect(uploads).toEqual(files);
      expect(await authorize?.()).toBe(true);
      expect(await authorize?.()).toBe(true);
      expect(await authorize?.()).toBe(false);
      return { kind: "delivered", messageId: "F123", uploadTs: "1710000002.000003" };
    };
    const target = { teamId: account, generation, channelId: root.channelId, threadTs: root.threadTs };
    expect(await adapter.transport.post({ target, text: "screens", files, authorize: async () => true })).toEqual({
      kind: "delivered",
      messageId: "F123",
      uploadTs: "1710000002.000003",
    });
    transport.post = gatewayPost;
    const result = await adapter.transport.post({
      target: { teamId: account, generation, channelId: root.channelId, threadTs: root.threadTs },
      text: "answer",
      authorize: async () => allowed,
    });
    expect(result).toEqual({ kind: "accessDenied" });
    expect(calls).toEqual([]);
  } finally {
    controller.abort();
    transport.close();
    gateways.delete(ctx.projectId);
  }
});

test("overlapping threads in a shared session have separate requests even when live steering is available", async () => {
  const fixture = await setup();
  const { storage, ctx, drain, submitted, posts, finish } = fixture;
  joinSteeredReplies(fixture);
  const { harness: _, ...rest } = binding;
  await writeBinding(storage, { ...rest, sessionId: "chosen" });
  ctx.sessions.get = async () =>
    ({ ...(await ctx.sessions.getConversation("chosen")).session, id: "chosen" }) as NonNullable<
      Awaited<ReturnType<typeof ctx.sessions.get>>
    >;
  const other = { ...root, threadTs: "1710000003.000003", messageTs: "1710000003.000003", eventId: "EvOther" };
  for (const event of [root, other]) {
    await acceptInbound(storage, event);
    for (let i = 0; i < 3; i++) await drain();
  }
  expect(submitted.map((item) => item.target)).toEqual(Array(2).fill({ kind: "existing", sessionId: "chosen" }));
  expect((await readInbound(storage, inboundId(other))).value?.requestId).toBe("request-2");
  finish(0);
  finish(1);
  for (let i = 0; i < 5; i++) await drain();
  expect(posts.map((p) => p.target.threadTs).sort()).toEqual([root.threadTs, other.threadTs].sort());
});

import { gateway } from "channel-slack/src/provider";

test.each([
  [1, "offline"],
  [2, "offline"],
  [3, "credential_unavailable"],
] as const)("Slack discovery exit %s reports %s", async (exitCode, health) => {
  const { ctx } = await setup();
  ctx.source = "automation";
  const worker = (commandRef: string, runId: string) => ({
    ...ctx,
    invocation: {
      authority: {
        version: 1 as const,
        projectId: ctx.projectId,
        deviceId: running.deviceId,
        subject: { kind: "automation" as const, deviceId: running.deviceId, commandRef, runId },
      },
    },
  });
  ctx.workspaces.getDefault = async () => ({
    id: running.workspaceId,
    rootPath: "/test",
    isDefault: true,
    executionKind: "local",
  });
  ctx.process.run = async () => ({ exitCode, stdout: "", stderr: "" }) as never;
  const router = worker("pstdio.channels.command.supervise", "router");
  const socket = worker("pstdio.channel-slack.command.gateway", "socket");
  const request = {
    account: running.teamId,
    appId: running.inboundAppId,
    generation: running.generation,
    workspaceId: running.workspaceId,
  };
  ctx.automation.enqueue = async () => ({ id: "socket" }) as never;
  ctx.automation.get = async () => ({ status: "queued" }) as never;
  ctx.automation.cancel = async () => undefined as never;
  await describeSlack.run(router, { request: { ...request, operation: "start" } });
  try {
    expect(await gateway.run(socket, { request: { ...running, router: "router" } })).toEqual({ health });
  } finally {
    await describeSlack.run(router, { request: { ...request, operation: "stop" } });
  }
});

test.each([
  undefined,
  1,
])("recovery cleans up without restoring revoked working indicators (generation %s)", async (generation) => {
  const { ctx, storage, transport, drain } = await setup();
  await acceptInbound(storage, root, generation);
  for (let i = 0; i < 3; i++) await drain();
  const calls: string[] = [];
  const worker = {
    ...ctx,
    workingIds: new Set<string>(),
    restoreOwner: () => calls.push("restored"),
    statusReady: () => calls.push("ready"),
  };
  await drainInbound(worker, { ...running, legacyRevoked: true, deliveryGeneration: 2 }, transport, async () => true);
  expect(calls).toEqual(["ready"]);
  expect((await readInbound(storage, inboundId(root))).value?.status).toBe("skipped");
});
