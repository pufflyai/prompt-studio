import { expect, test } from "bun:test";
import type { CommandContext, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { channelCommands } from "./commands";
import { type DeliveryTransport, resolveDelivery } from "./delivery";
import { acceptInbound, type Binding, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import { conversations } from "./inspect";
import { planOpening } from "./reply-plan";
import type { SlackMessage } from "./slack-ingress";
import {
  type Connection,
  channelIndexes,
  deliveryJournal,
  listDeliveries,
  readConnection,
  writeConnection,
} from "./store";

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
          { type: "text", text: "Private preamble" },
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
    async post({ target, text }) {
      posts.push({ target, text });
      return { kind: "delivered", messageId: "1710000010.123456" };
    },
  };
  const drain = (connection = running) => drainInbound(ctx, connection, transport, async () => true);
  const finish = (index: number, assistantMessageIds = ["first"]) => {
    const key = submitted[index]!.key;
    completed.set(key, { ...completed.get(key)!, status: "completed", assistantMessageIds });
  };
  return { storage, drain, submitted, posts, finish, ctx, transport };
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
    english: "compatible Supervisor",
    french: "extension Supervisor compatible",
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

test.each(["completed", "disabled"])("selected session accepts only its exact request’s reply (%s)", async (result) => {
  const { storage, ctx, drain, submitted, finish, posts } = await setup();
  const { harness: _, ...rest } = binding;
  await writeBinding(storage, { ...rest, sessionId: "chosen" });
  await writeConnection(storage, (await readConnection(storage)).record, running);
  ctx.sessions.get = async () =>
    ({ ...(await ctx.sessions.getConversation("chosen")).session, id: "chosen" }) as NonNullable<
      Awaited<ReturnType<typeof ctx.sessions.get>>
    >;
  await acceptInbound(storage, root);
  for (let n = 0; n < 3; n++) await drain();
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
    expect((await listDeliveries(storage)).records).toHaveLength(0);
    expect(posts).toHaveLength(0);
    return;
  }
  finish(0);
  await drain();
  await drain();
  expect(posts.map((p) => [p.target.threadTs, p.text])).toEqual([[root.threadTs, "Just this reply"]]);
  await expect(answer()).rejects.toThrow();
});
test("mentions only ignores replies without another mention", async () => {
  const { storage } = await setup();
  await writeBinding(storage, { ...binding, mentionsOnly: true });
  expect(await acceptInbound(storage, root)).toBe("persisted");
  expect(await acceptInbound(storage, reply)).toBe("ignored");
  expect(await acceptInbound(storage, { ...reply, kind: "app_mention" })).toBe("persisted");
});
