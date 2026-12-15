import { expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type CommandContext,
  DEFAULT_DATA_TABLE_SETTINGS,
  type SessionSubmissionInput,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { type DeliveryTransport, resolveDelivery } from "./delivery";
import { gatewayStream } from "./gateway-protocol";
import { gatewayReactions, receiveReactions, recoverReaction } from "./gateway-reactions";
import { acceptInbound, type Binding, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import { authorizeReaction, reactionPermissions } from "./reaction-permission";
import type { SlackMessage } from "./slack-ingress";
import { openSlackOutbound } from "./slack-outbound";
import { type Connection, channelIndexes, deliveryJournal, listDeliveries } from "./store";
import { channelViews } from "./views";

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
          expect(input.params).toMatchObject({ prompt: task.text });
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

  const view = channelViews.find(({ id }) => id === "conversations");
  if (!view) throw new Error("Missing Channels conversation view");
  for (const [locale, guidance] of [
    ["en-GB", scenario.english],
    ["fr-CA", scenario.french],
  ] as const) {
    const { rows } = await view.body.query(ctx, {
      renderer: { rendererId: view.ref.id },
      filter: { conjunction: "and", rules: [] },
      sorts: [],
      settings: DEFAULT_DATA_TABLE_SETTINGS,
      page: {
        offset: 0,
        limit: 25,
        fields: ["id", "status", "diagnostic"],
        search: "",
        viewer: { locale, timeZone: "UTC", now: "2026-12-11T00:00:00Z" },
      },
    });
    expect(rows[0]?.values).toMatchObject({ diagnostic: expect.stringContaining(guidance) });
    expect(JSON.stringify(rows)).not.toContain(privateReason);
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

test.each(["reply", "skip", "fail"])("only new authorized messages get eyes until %s", async (outcome) => {
  const { storage, ctx, transport, finish, posts } = await setup(() => {
    if (outcome === "fail") throw refused("Unavailable");
  });
  const calls: string[] = [];
  const accept = (message: SlackMessage) => acceptInbound(storage, message, () => calls.push("add"));
  const worker = { ...ctx, clearReaction: (event: { messageTs: string }) => calls.push(`remove ${event.messageTs}`) };
  const drain = () => drainInbound(worker, running, transport, async () => true);
  expect(await accept({ ...root, senderId: "U456" })).toBe("ignored");
  expect(await accept({ ...root, kind: "message" })).toBe("ignored");
  expect(calls).toEqual([]);
  expect(await accept(root)).toBe("persisted");
  expect(await accept({ ...root, eventId: "Ev999" })).toBe("persisted");
  await Bun.sleep(0);
  expect(calls).toEqual(["add"]);
  if (outcome === "skip") await writeBinding(storage, { ...binding, enabled: false });
  await drain();
  await drain();
  if (outcome === "reply") {
    expect(calls).toEqual(["add"]);
    finish(0);
    await drain();
    await drain();
  }
  expect(calls).toEqual(["add", `remove ${root.messageTs}`]);
  expect(posts).toHaveLength(outcome === "reply" ? 1 : 0);
});

test("eyes stay until Slack accepts the first stream chunk and clear before stop", async () => {
  const { storage, ctx, transport, finish } = await setup();
  await writeBinding(storage, { ...binding, replyMode: "stream" });
  const calls: string[] = [];
  const reactions = gatewayReactions(running, async () => calls.push("remove"));
  const worker = { ...ctx, clearReaction: reactions.remove };
  transport.stream = async ({ action }) => {
    calls.push(action.kind);
    return { kind: "delivered", messageId: "1710000010.123456" };
  };
  await acceptInbound(storage, root, () => calls.push("add"));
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
  const worker = { ...ctx, clearReaction: reactions.remove };
  transport.post = async () => {
    calls.push("post");
    if (calls.length === 4) return { kind: "rateLimited", retryAfterMs: 2000 };
    return { kind: "delivered", messageId: "1710000010.123456" };
  };
  await acceptInbound(storage, root, () => calls.push("add"));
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

test("revoking a binding during persistence suppresses eyes", async () => {
  const { storage } = await setup();
  const commit = storage.records.commit.bind(storage.records);
  storage.records.commit = async (input) => {
    storage.records.commit = commit;
    await writeBinding(storage, { ...binding, enabled: false });
    return commit(input);
  };
  const calls: string[] = [];
  const reactions = gatewayReactions(running, async () => calls.push("add"));
  await acceptInbound(storage, root, (event) => reactions.accept(storage, event, async () => true));
  await Bun.sleep(0);
  expect(calls).toEqual([]);
});

test.each([
  "normal",
  "shared",
  "restart",
  "revoked",
])("accepted Slack request checks the live audience before eyes and admission (%s)", async (scenario) => {
  const shared = scenario === "shared";
  const calls: string[] = [];
  const removed = Promise.withResolvers<void>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test")
        return Response.json({ ok: true, team_id: root.teamId, user_id: root.botUserId });
      if (method === "/api/conversations.info")
        return Response.json({
          ok: true,
          channel: { id: root.channelId, is_ext_shared: false, is_pending_ext_shared: shared },
        });
      if (method.startsWith("/api/reactions.")) {
        const fields = await request.formData();
        calls.push([method, fields.get("timestamp"), fields.get("name")].join(" "));
        if (method.endsWith("remove")) removed.resolve();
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
      const denied = Promise.withResolvers<void>();
      const permissions = reactionPermissions({ teamId: running.teamId, generation: running.generation }, (frame) => {
        void (async () => {
          if (scenario === "revoked") await writeBinding(storage, { ...binding, enabled: false });
          const response = await authorizeReaction(storage, running, [...gatewayStream()(frame)][0], async () => true);
          if (response) permissions.receive([...gatewayStream()(response)][0]);
          denied.resolve();
        })();
      });
      const receive = receiveReactions(running, transport.botUserId, transport.react, () => {}, permissions.check);
      const reactions = gatewayReactions({ teamId: running.teamId, generation: running.generation }, async (frame) => {
        for (const value of gatewayStream()(frame)) {
          if ((value as { action: string }).action === "add") calls.push("request");
          if (scenario !== "restart" || (value as { action: string }).action === "add") receive(value);
        }
      });
      const drain = () =>
        drainInbound(
          { ...ctx, addReaction: reactions.add, clearReaction: reactions.remove },
          running,
          transport,
          async () => true,
        );
      expect(await acceptInbound(storage, root, (event) => reactions.accept(storage, event, async () => true))).toBe(
        "persisted",
      );
      if (scenario === "revoked") await denied.promise;
      await drain();
      // The worker polls every 500 ms. Exercise a normal pass without
      // synchronizing admission on the reaction response.
      await Bun.sleep(100);
      await drain();
      if (scenario === "revoked") {
        expect((await readInbound(storage, inboundId(root))).value?.diagnostic).toBe("binding_changed");
        expect(calls).toEqual(["request"]);
        return;
      }
      if (shared) {
        expect((await readInbound(storage, inboundId(root))).value?.diagnostic).toBe("audience_unavailable");
        expect(calls).not.toContain("admission");
        expect(calls.some((call) => call.startsWith("/api/reactions."))).toBe(false);
        return;
      }
      finish(0);
      await drain();
      await drain();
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
      expect(calls.indexOf("request")).toBeLessThan(calls.indexOf("admission"));
      expect(calls.filter((call) => !call.endsWith("stopStream"))).toEqual([
        "request",
        `/api/reactions.add ${root.messageTs} eyes`,
        "admission",
        "/api/chat.startStream",
        `/api/reactions.remove ${root.messageTs} eyes`,
      ]);
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("a slow binding recheck cannot delay ingress or overtake admission and cleanup", async () => {
  const calls: string[] = [];
  const { storage, ctx, transport } = await setup(() => {
    calls.push("admission");
    throw refused("Unavailable");
  });
  const blocked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = storage.records.read.bind(storage.records);
  let reads = 0;
  storage.records.read = async (id) => {
    if (id === storage.records.id("binding/C123") && ++reads === 2) {
      blocked.resolve();
      await release.promise;
    }
    return read(id);
  };
  const reactions = gatewayReactions(running, async (frame) =>
    calls.push(([...gatewayStream()(frame)][0] as { action: string }).action),
  );
  const drain = () =>
    drainInbound(
      { ...ctx, addReaction: reactions.add, clearReaction: reactions.remove },
      running,
      transport,
      async () => true,
    );
  expect(await acceptInbound(storage, root, (event) => reactions.accept(storage, event, async () => true))).toBe(
    "persisted",
  );
  await blocked.promise;
  await drain();
  await drain();
  release.resolve();
  await Bun.sleep(0);
  expect(calls).toEqual(["add", "admission", "remove"]);
});

test("a follow-up receives eyes even while the preceding admission is blocked", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const { storage, drain } = await setup(async () => {
    entered.resolve();
    await release.promise;
  });
  await acceptInbound(storage, root);
  await drain();
  const processing = drain();
  await entered.promise;
  const added = Promise.withResolvers<void>();
  const reactions = gatewayReactions(running, async () => added.resolve());
  try {
    expect(await acceptInbound(storage, reply, (event) => reactions.accept(storage, event, async () => true))).toBe(
      "persisted",
    );
    await added.promise;
  } finally {
    release.resolve();
    await processing;
  }
});
