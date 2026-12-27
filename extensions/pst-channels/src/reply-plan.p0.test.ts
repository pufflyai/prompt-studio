import { expect, setSystemTime, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { commandRef } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { channelsStorage } from "./channels-storage.fixture";
import { type DeliveryTransport, type PostResult, resolveDelivery, type SlackStreamAction } from "./delivery";
import { acceptInbound, type Binding, inboundId, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import { outboundWorker } from "./outbound";
import { earlyPlanText } from "./plan-opening";
import { enqueuePost, post, postAllowed } from "./post";
import { permit, providerTransport } from "./provider-worker";
import { recoverReaction } from "./reaction-recovery";
import { planOpening, planStepIds, planStoppedNote } from "./reply-plan";
import { maxSlackReplyLength, planReplySegments } from "./reply-segments";
import type { SlackMessage } from "./slack-ingress";
import { type Connection, deliveryJournal, readConnection, save, stageDeliveryPayload, writeConnection } from "./store";
import { react, reactionRoutes } from "./task-reaction";
import { replyId } from "./task-reply";
import { maxRequestPromptLength, slackRequest } from "./thread-reply";

type Messages = Awaited<ReturnType<CommandContext["sessions"]["getConversation"]>>["messages"];

const agentTarget = { agentId: "agent-a", revision: "approved" };
const binding: Binding = {
  schema: 1,
  generation: 1,
  enabled: true,
  teamId: "T123",
  appId: "A123",
  channelId: "C123",
  senderIds: ["U123"],
  workspaceId: "workspace-a",
  agentTarget,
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
  text: "Fix the failing build",
};
const requestId = "native-session:1";
const prompt = (id: string): Messages[number] => ({
  id: `user-${id}`,
  role: "user",
  parts: [{ type: "text", text: "Fix the failing build" }],
  sender: { type: "user", id: "slack", name: "Slack", requestId: id },
});
const planned: Messages = [
  prompt(requestId),
  {
    id: "opening",
    role: "assistant",
    parts: [
      { type: "text", text: "I will check the latest CI run and assign the fix." },
      { type: "tool", tool: "shell" },
    ],
  },
];
const opening = "I will check the latest CI run and assign the fix.";
const answered: Messages = [
  ...planned,
  { id: "answer", role: "assistant", parts: [{ type: "text", text: "The build is green again." }] },
];

const setup = async ({
  replyMode,
  session,
}: {
  replyMode?: Binding["replyMode"];
  session?: "new" | "existing";
} = {}) => {
  const storage = channelsStorage();
  const { agentTarget: _agent, ...source } = binding;
  const target = session === "new" ? { harness: { harnessId: "agent" } } : { sessionId: "native-session" };
  await writeBinding(storage, {
    ...(session ? { ...source, ...target } : binding),
    ...(replyMode ? { replyMode } : {}),
  });
  const audiencePartition = (threadId: string) =>
    Bun.CryptoHasher.hash(
      "sha256",
      JSON.stringify([agentTarget.agentId, agentTarget.revision, "A123", "T123", "C123", threadId, 1]),
      "hex",
    );
  const state = {
    messages: [prompt(requestId)] as Messages,
    receipt: null as (SessionSubmissionReceipt & { audiencePartition: string }) | null,
    // The Slack event whose request the receipt belongs to.
    receiptEvent: "",
    prompts: [] as string[],
    // A command error the Supervisor returns instead of a receipt, such as a deleted session.
    refusal: null as string | (() => string) | null,
    // Transcripts for the next reads in order, to model a conversation that changes between reads.
    nextReads: [] as Messages[],
  };
  const defaults = makeCommandContext({ storage, params: {} });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project-a",
      sessions: {
        ...defaults.sessions,
        submissions: { get: async () => null, submit: async () => Promise.reject(new Error("unused")) },
        getConversation: async () => {
          return { session: {} as never, messages: state.nextReads.shift() ?? state.messages };
        },
      },
      commands: {
        ...defaults.commands,
        execute: (async (command, input) => {
          const refusal = typeof state.refusal === "function" ? state.refusal() : state.refusal;
          if (refusal) {
            const status = refusal === "target_unavailable" ? "rejected" : "failed";
            return { ok: false, status, code: refusal, reason: refusal };
          }
          const { eventId, threadId } = input.params as { eventId: string; threadId: string };
          if (command.id === "external-start" || command.id === "external-continue") {
            state.prompts.push(String((input.params as { prompt: string }).prompt));
            state.receiptEvent = eventId;
            state.receipt = {
              key: "external-key",
              sessionId: "native-session",
              requestId: command.id === "external-start" ? requestId : `native-session:${state.prompts.length}`,
              projectId: "project-a",
              deviceId: "device-a",
              status: "running",
              assistantMessageIds: [],
              audiencePartition: audiencePartition(threadId),
            };
          }
          return {
            ok: true,
            status: "success",
            value: {
              contractVersion: 1,
              runId: "external-key",
              status: state.receipt && state.receiptEvent === eventId ? "submitted" : "queued",
              target: state.receiptEvent === eventId ? state.receipt : null,
            },
          };
        }) as CommandContext["commands"]["execute"],
      },
    },
  });
  // Messages whose eyes reaction was cleared.
  const cleared: string[] = [];
  Object.assign(ctx, { clearReaction: (event: { id: string }) => cleared.push(event.id) });
  const posts: string[] = [];
  const gateway = { up: true, calls: 0, down: (_call: number) => false };
  const permission = async (authorize?: () => Promise<boolean | "pending">): Promise<PostResult | undefined> => {
    // Like the Slack outbound, a failed lookup leaves the write for a later attempt.
    const allowed = authorize ? await authorize().catch(() => "pending" as const) : true;
    if (allowed === "pending") return { kind: "authorizationPending" };
    if (allowed !== true) return { kind: "accessDenied" };
  };
  const hooks = {
    beforeWrite: async () => {},
    stream: async (_action: SlackStreamAction): Promise<PostResult | undefined> => undefined,
  };
  const actions: SlackStreamAction[] = [];
  const transport: DeliveryTransport = {
    async post({ text, authorize }) {
      await hooks.beforeWrite();
      const denied = await permission(authorize);
      if (denied) return denied;
      posts.push(text);
      return { kind: "delivered", messageId: "1710000010.000001" };
    },
    async stream({ action, authorize }) {
      const outcome = await hooks.stream(action);
      if (outcome) return outcome;
      const denied = await permission(authorize);
      if (denied) return denied;
      actions.push(action);
      return { kind: "delivered", messageId: "messageId" in action ? action.messageId : "1710000020.000001" };
    },
  };
  const drain = async (times = 1, connection = running) => {
    for (let index = 0; index < times; index++)
      await drainInbound(ctx, connection, transport, async () => {
        gateway.calls++;
        return gateway.up && !gateway.down(gateway.calls);
      });
  };
  const finish = (status: SessionSubmissionReceipt["status"], messages = answered) => {
    state.messages = messages;
    if (state.receipt) state.receipt = { ...state.receipt, status, assistantMessageIds: ["opening", "answer"] };
  };
  const inbound = async () => (await readInbound(storage, inboundId(root))).value;
  await acceptInbound(storage, root);
  return { ctx, storage, state, posts, actions, hooks, gateway, transport, drain, finish, inbound, cleared };
};

test("reads only a settled opening that belongs to the request", () => {
  const opening = planned[1]!;
  const textOnly = { ...opening, parts: [{ type: "text" as const, text: "I will look." }] };
  expect(earlyPlanText(requestId, [prompt(requestId)])).toBeUndefined();
  expect(earlyPlanText(requestId, [prompt(requestId), textOnly])).toBeUndefined();
  expect(earlyPlanText(requestId, [prompt(requestId), textOnly, answered[2]!])).toBe("I will look.");
  expect(earlyPlanText(requestId, planned)).toBe("I will check the latest CI run and assign the fix.");
  expect(earlyPlanText("other:2", planned)).toBeUndefined();
  const toolFirst = { ...opening, parts: [{ type: "tool" as const, tool: "shell" }] };
  expect(earlyPlanText(requestId, [prompt(requestId), toolFirst])).toBeNull();
  expect(earlyPlanText(requestId, [...planned, prompt("native-session:2")])).toBe(
    "I will check the latest CI run and assign the fix.",
  );
  // A quiet reply is never an opening.
  const quiet = {
    ...opening,
    parts: [{ type: "text" as const, text: "NO_SLACK_REPLY" }, { type: "step-finish" as const }],
  };
  expect(earlyPlanText(requestId, [prompt(requestId), quiet])).toBeNull();
  // Codex emits the opening and the tool call as separate assistant messages.
  const separate = [
    prompt(requestId),
    textOnly,
    { id: "tool", role: "assistant" as const, parts: planned[1]!.parts.slice(1) },
  ];
  expect(earlyPlanText(requestId, separate)).toBe("I will look.");
  // A finished step settles an opening that is still followed by a long silence.
  for (const part of [{ type: "step-finish" as const }, { type: "reasoning" as const, text: "Checking CI" }]) {
    const finished = { ...textOnly, parts: [...textOnly.parts, part] };
    expect(earlyPlanText(requestId, [prompt(requestId), finished])).toBe("I will look.");
  }
  const streaming = { ...textOnly, parts: [...textOnly.parts, { type: "loading" as const }] };
  expect(earlyPlanText(requestId, [prompt(requestId), streaming])).toBeUndefined();
  // Text after the first finished step is progress, not part of the opening.
  const progress = {
    ...textOnly,
    parts: [
      ...textOnly.parts,
      { type: "reasoning" as const, text: "" },
      { type: "text" as const, text: "Update one." },
    ],
  };
  expect(earlyPlanText(requestId, [prompt(requestId), progress])).toBe("I will look.");
  // A failed turn's system error never completes a fragment.
  const fragment = { ...textOnly, parts: [{ type: "text" as const, text: "I will investigate the" }] };
  const failure = { id: "error", role: "system" as const, parts: [{ type: "text" as const, text: "Turn failed." }] };
  expect(earlyPlanText(requestId, [prompt(requestId), fragment, failure])).toBeUndefined();
});

test("an unmentioned follow-up posts its plan before it acts, and a quiet acknowledgement stays silent", async () => {
  const { storage, state, posts, drain, finish } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish("completed");
  await drain(4);
  expect(posts).toEqual([opening, "The build is green again."]);
  const followUp = async (eventId: string, text: string, ts: string) => {
    const message = { ...root, kind: "message" as const, text, eventId, messageTs: ts };
    await acceptInbound(storage, message);
    await drain(3);
    return state.receipt!.requestId;
  };
  const second = await followUp("Ev-rerun", "can you also rerun the flaky test", "1710000005.000001");
  expect(second).toBe("native-session:2");
  expect(state.prompts[1]).toContain("write one or two sentences saying what you will do");
  const rerun = (parts: Messages[number]["parts"]): Messages => [
    ...answered,
    prompt(second),
    { id: "rerun", role: "assistant", parts },
  ];
  // A settled opening posts while the agent is still reasoning, before any tool.
  state.messages = rerun([
    { type: "text", text: "I will rerun the flaky test." },
    { type: "reasoning", text: "" },
  ]);
  await drain(3);
  expect(posts.at(-1)).toBe("I will rerun the flaky test.");
  state.messages = rerun([
    { type: "text", text: "I will rerun the flaky test." },
    { type: "reasoning", text: "" },
    { type: "tool", tool: "shell" },
  ]);
  await drain(3);
  expect(posts).toHaveLength(3);
  state.messages = [
    ...rerun(state.messages.at(-1)!.parts),
    { id: "done", role: "assistant", parts: [{ type: "text", text: "It passed." }] },
  ];
  state.receipt = { ...state.receipt!, status: "completed", assistantMessageIds: ["rerun", "done"] };
  await drain(4);
  expect(posts.slice(2)).toEqual(["I will rerun the flaky test.", "It passed."]);
  const third = await followUp("Ev-thanks", "thanks", "1710000006.000001");
  state.messages = [
    ...state.messages,
    prompt(third),
    { id: "quiet", role: "assistant", parts: [{ type: "text", text: "NO_SLACK_REPLY" }] },
  ];
  await drain(3);
  state.receipt = { ...state.receipt!, status: "completed", assistantMessageIds: ["quiet"] };
  await drain(4);
  expect(posts).toHaveLength(4);
  const statusOf = async (messageTs: string) =>
    (await readInbound(storage, inboundId({ ...root, messageTs }))).value?.status;
  expect(await statusOf("1710000005.000001")).toBe("completed");
  expect(await statusOf("1710000006.000001")).toBe("completed");
});

test("a plan waiting on an approval still posts", async () => {
  const { state, posts, drain } = await setup();
  await drain(2);
  state.messages = planned;
  state.receipt = { ...state.receipt!, status: "awaiting-input" };
  await drain(2);
  expect(posts).toEqual(["I will check the latest CI run and assign the fix."]);
});

test("a request that ends while its plan is being authorized never posts the plan", async () => {
  const { state, posts, actions, hooks, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  hooks.beforeWrite = async () => {
    if (state.receipt) state.receipt = { ...state.receipt, status: "cancelled" };
  };
  await drain(2);
  expect(posts).toEqual([]);
  finish("cancelled", planned);
  await drain(3);
  expect(posts).toEqual([]);
  expect(actions).toEqual([]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "request_failed" });
});

test("a revoked conversation never receives partial Supervisor text", async () => {
  const { storage, state, posts, actions, drain, finish, inbound } = await setup();
  await drain(2);
  await writeBinding(storage, { ...binding, senderIds: [] });
  state.messages = planned;
  await drain(3);
  finish("completed");
  await drain(3);
  expect(posts).toEqual([]);
  expect(actions).toEqual([]);
  expect((await inbound())?.status).toBe("skipped");
});

test("a queued follow-up never ends the active request's opening early", async () => {
  const { state, posts, drain } = await setup();
  await drain(2);
  const queued: Messages[number] = {
    id: "queued-prompt-native-session-2",
    role: "user",
    parts: [{ type: "text", text: "Also check the docs" }],
  };
  state.messages = [prompt(requestId), queued];
  await drain(2);
  const growing = { id: "opening", role: "assistant" as const, parts: [{ type: "text" as const, text: "I will ch" }] };
  state.messages = [prompt(requestId), growing, queued];
  await drain(2);
  expect(posts).toEqual([]);
  state.messages = [...planned, queued];
  await drain(2);
  expect(posts).toEqual(["I will check the latest CI run and assign the fix."]);
});

test("the plan opening counts toward the Supervisor prompt limit with many shared files", async () => {
  const { ctx, storage } = await setup();
  const long = {
    ...root,
    senderName: "Sam",
    eventId: "Ev-long",
    messageTs: "1710000006.000001",
    threadTs: "1710000006.000001",
    text: "x".repeat(12_000),
  };
  await acceptInbound(storage, long);
  const event = (await readInbound(storage, inboundId(long))).value!;
  const files = Array.from({ length: 20 }, (_, index) => ({
    slackFileId: `F${String(index).padStart(3, "0")}`,
    name: `${"n".repeat(112)}-${index}.mov`,
    skipped: "too_large" as const,
  }));
  const extraFileNames = Array.from({ length: 30 }, (_, index) => `${"m".repeat(112)}-${index}.mov`);
  const { text } = await slackRequest(ctx, { ...event, extraFileNames }, files, planOpening, true);
  expect(text.startsWith(`[slack-sender=U2Ft]\n${planOpening}`)).toBe(true);
  expect(text.length).toBeLessThanOrEqual(maxRequestPromptLength);
  expect(text.length).toBeGreaterThan(maxRequestPromptLength - 300);
});

test("a Supervisor that withdraws approval while the plan is being written never posts it", async () => {
  const { state, posts, hooks, drain, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  hooks.beforeWrite = async () => {
    state.refusal = "target_unavailable";
  };
  await drain(2);
  hooks.beforeWrite = async () => {};
  await drain(2, { ...running, runId: "reconnected" });
  expect(posts).toEqual([]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "target_unavailable" });
});

test("revoked Supervisor approval after the plan posted sends nothing more", async () => {
  const { state, posts, drain, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  state.refusal = "target_unavailable";
  await drain(3);
  expect(posts).toEqual([opening]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "target_unavailable" });
});

test("a text-only opening posts while the request waits for an approval", async () => {
  const { state, posts, drain } = await setup();
  await drain(2);
  state.messages = [
    prompt(requestId),
    { id: "opening", role: "assistant", parts: [{ type: "text", text: "I will look." }] },
  ];
  await drain(2);
  expect(posts).toEqual([]);
  state.receipt = { ...state.receipt!, status: "awaiting-input" };
  await drain(2);
  expect(posts).toEqual(["I will look."]);
});

test("an addressed opening that stays unchanged posts without another signal", async () => {
  const { state, posts, drain } = await setup();
  try {
    setSystemTime(new Date("2026-12-15T12:00:00Z"));
    await drain(2);
    const opening: Messages[number] = { id: "opening", role: "assistant", parts: [{ type: "text", text: "I will" }] };
    state.messages = [prompt(requestId), opening];
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:00:04Z"));
    // Text that is still growing restarts the wait.
    state.messages = [prompt(requestId), { ...opening, parts: [{ type: "text", text: "I will look." }] }];
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:00:08Z"));
    await drain(2);
    expect(posts).toEqual([]);
    setSystemTime(new Date("2026-12-15T12:00:10Z"));
    await drain(2);
    expect(posts).toEqual(["I will look."]);
  } finally {
    setSystemTime();
  }
});

test("text that is still streaming never settles by waiting", async () => {
  const { state, posts, drain } = await setup();
  try {
    setSystemTime(new Date("2026-12-15T12:00:00Z"));
    await drain(2);
    // A complete sentence that is still streaming waits, however long it stays unchanged.
    const text = { type: "text" as const, text: "I will look." };
    state.messages = [prompt(requestId), { id: "opening", role: "assistant", parts: [text, { type: "loading" }] }];
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:01:00Z"));
    await drain(2);
    expect(posts).toEqual([]);
    state.messages = [prompt(requestId), { id: "opening", role: "assistant", parts: [text] }];
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:02:00Z"));
    await drain(2);
    expect(posts).toEqual(["I will look."]);
  } finally {
    setSystemTime();
  }
});

test("a gateway that recovers mid-check never skips the Supervisor approval check", async () => {
  const { state, posts, gateway, drain } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  // The session is gone when the event is read, and approval is revoked before the stopped note.
  let lookups = 0;
  state.refusal = () => (lookups++ === 0 ? "expired_submission_key" : "target_unavailable");
  // The gateway drops on every other check, so a second look would always find it back.
  gateway.calls = 0;
  gateway.down = (call) => call % 2 === 0;
  await drain(3);
  expect(posts).toEqual([opening]);
});

test("a plain text fragment never settles by waiting", async () => {
  const { state, posts, drain } = await setup();
  try {
    setSystemTime(new Date("2026-12-15T12:00:00Z"));
    await drain(2);
    // Codex streams text deltas as ordinary messages without a loading marker.
    state.messages = [
      prompt(requestId),
      { id: "opening", role: "assistant", parts: [{ type: "text", text: "I will" }] },
    ];
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:01:00Z"));
    await drain(2);
    expect(posts).toEqual([]);
  } finally {
    setSystemTime();
  }
});

test("an opening that changes and changes back waits again before it posts", async () => {
  const { state, posts, drain } = await setup();
  const say = (text: string) => {
    state.messages = [prompt(requestId), { id: "opening", role: "assistant", parts: [{ type: "text", text }] }];
  };
  try {
    setSystemTime(new Date("2026-12-15T12:00:00Z"));
    await drain(2);
    say("I will look.");
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:00:03Z"));
    say("I will look. Then");
    await drain(2);
    setSystemTime(new Date("2026-12-15T12:00:06Z"));
    say("I will look.");
    await drain(2);
    expect(posts).toEqual([]);
    setSystemTime(new Date("2026-12-15T12:00:12Z"));
    await drain(2);
    expect(posts).toEqual(["I will look."]);
  } finally {
    setSystemTime();
  }
});

test("an opening settles on waiting for input or on a full-width sentence end", () => {
  const fragment = {
    id: "opening",
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: "Checking CI" }],
  };
  expect(earlyPlanText(requestId, [prompt(requestId), fragment])).toBeUndefined();
  expect(earlyPlanText(requestId, [prompt(requestId), fragment], () => false, true)).toBe("Checking CI");
  const japanese = { ...fragment, parts: [{ type: "text" as const, text: "確認します。" }] };
  expect(earlyPlanText(requestId, [prompt(requestId), japanese], () => true)).toBe("確認します。");
});

test("posts the plan while the Supervisor runs and the answer as a new reply, without duplicates", async () => {
  const { state, posts, actions, drain, finish, inbound } = await setup();
  await drain(3);
  expect(state.prompts[0]).toContain("write one or two sentences saying what you will do");
  expect(posts).toEqual([]);
  state.messages = planned;
  await drain(3);
  expect(posts).toEqual([opening]);
  expect((await inbound())?.status).toBe("submitted");
  finish("completed");
  // A restarted gateway must reuse the delivered plan and the journaled answer.
  await drain(2, { ...running, runId: "restarted" });
  await drain(3);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect(actions).toEqual([]);
  expect((await inbound())?.status).toBe("completed");
});

test("a stream reply starts a new message below the plan", async () => {
  const { state, posts, actions, drain, finish, inbound } = await setup({ replyMode: "stream" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish("completed");
  await drain(4);
  expect(posts).toEqual([opening]);
  expect(actions.map(({ kind }) => kind)).toEqual(["start", "stop"]);
  expect((await inbound())?.status).toBe("completed");
});

test("multipart replies post every segment below the plan", async () => {
  const { state, posts, drain, finish, inbound } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const long = `${"a".repeat(2900)}\n\n${"b".repeat(200)}`;
  finish("completed", [...planned, { id: "answer", role: "assistant", parts: [{ type: "text", text: long }] }]);
  await drain(4);
  expect(posts).toEqual([opening, `${"a".repeat(2900)}\n\n`, "b".repeat(200)]);
  expect((await inbound())?.status).toBe("completed");
});

test.each(["failed", "cancelled"] as const)("a %s run notes below its plan that it stopped", async (end) => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish(end, planned);
  await drain(3);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "request_failed" });
});

const spoken = (...parts: Messages[number]["parts"]): Messages => [
  prompt(requestId),
  // The receipt lists both assistant messages, so the first one stays empty here.
  { id: "opening", role: "assistant", parts: [] },
  { id: "answer", role: "assistant", parts },
];

test.each([
  undefined,
  "multipart",
  "stream",
] as const)("an answer written in the same message as its plan never repeats the plan (%s)", async (replyMode) => {
  const { state, posts, actions, drain, finish, inbound } = await setup({ replyMode });
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  await drain(2);
  expect(posts).toEqual([opening]);
  finish(
    "completed",
    spoken({ type: "text", text: opening }, { type: "reasoning", text: "" }, { type: "text", text: "Nothing to fix." }),
  );
  await drain(4);
  const sent = [...posts, ...actions.flatMap((action) => ("text" in action ? [action.text] : []))];
  expect(sent).toEqual([opening, "Nothing to fix."]);
  expect((await inbound())?.status).toBe("completed");
});

test("a short direct answer that posted early completes without posting it again", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: "The answer is 42." }, { type: "step-finish" });
  await drain(2);
  finish("completed", state.messages);
  await drain(4);
  expect(posts).toEqual(["The answer is 42."]);
  expect((await inbound())?.status).toBe("completed");
});

test.each([
  "post",
  "multipart",
  "stream",
] as const)("an opening too long for one Slack message is never repeated in the answer (%s)", async (mode) => {
  const { state, posts, actions, drain, finish } = await setup({ replyMode: mode === "post" ? undefined : mode });
  const long = `${"a".repeat(3100)}.`;
  await drain(2);
  state.messages = spoken({ type: "text", text: long }, { type: "reasoning", text: "" });
  await drain(2);
  finish(
    "completed",
    spoken({ type: "text", text: long }, { type: "reasoning", text: "" }, { type: "text", text: "Done." }),
  );
  await drain(4);
  const sent = [...posts, ...actions.flatMap((action) => ("text" in action ? [action.text] : []))];
  // Slack shows the opening shortened, so the answer carries on where it stopped.
  expect(sent).toEqual([`${"a".repeat(2999)}…`, `…${"a".repeat(101)}.Done.`]);
});

test("the plan never takes space from a long answer in the same message", async () => {
  const { state, posts, drain, finish } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  await drain(2);
  const long = "a".repeat(3000);
  finish(
    "completed",
    spoken({ type: "text", text: opening }, { type: "reasoning", text: "" }, { type: "text", text: `\n\n${long}` }),
  );
  await drain(4);
  expect(posts).toEqual([opening, long]);
});

test.each([
  { early: true, same: false },
  { early: false, same: false },
  { early: true, same: true },
])("draft replies preserve the opening %o", async ({ early, same }) => {
  const { storage, state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  if (early) await drain(2);
  const draft = same ? opening : "I assigned the fix to the build team.";
  const { record, value } = await readInbound(storage, inboundId(root));
  const customReplyDigest = Bun.CryptoHasher.hash("sha256", draft, "hex");
  await save(storage, record, { ...value!, customReplyDigest }, await stageDeliveryPayload(storage, draft));
  // The transcript has no final text, because the answer went through the reply command.
  finish("completed", planned);
  await drain(4);
  expect(posts).toEqual(same ? [opening] : [opening, draft]);
  expect((await inbound())?.status).toBe("completed");
});

test("a failed run without a plan gets no stopped note", async () => {
  const { posts, drain, finish, inbound } = await setup();
  await drain(2);
  finish("failed", [prompt(requestId)]);
  await drain(3);
  expect(posts).toEqual([]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "request_failed" });
});

test("a stopped note Slack refuses leaves a visible problem instead of a plain failure", async () => {
  const { state, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  transport.post = async () => ({ kind: "rejected" });
  finish("failed", planned);
  await drain(3);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "plan_note_failed" });
});

test("a retryable plan is delivered before the final answer even after completion", async () => {
  const { storage, state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  const post = transport.post;
  transport.post = async () => ({ kind: "rateLimited", retryAfterMs: 60_000 });
  await drain(2);
  expect(posts).toEqual([]);
  transport.post = post;
  finish("completed");
  await drain(4);
  expect(posts).toEqual([]);
  const plan = await deliveryJournal(storage).read(planStepIds((await inbound())!, requestId).plan);
  try {
    setSystemTime(plan!.retryAt! + 1);
    await drain(4);
    expect(posts).toEqual([opening, "The build is green again."]);
    expect((await inbound())?.status).toBe("completed");
  } finally {
    setSystemTime();
  }
});

test("receipt IDs recover the opening without user request metadata", async () => {
  const { posts, drain, finish } = await setup();
  await drain(2);
  finish("completed", answered.slice(1));
  await drain(4);
  expect(posts).toEqual([opening, "The build is green again."]);
});

// Fails the next save that marks a delivery delivered, after Slack accepted its post.
const failNextDeliveredSave = (storage: ReturnType<typeof channelsStorage>, status = "delivered") => {
  const commit = storage.records.commit.bind(storage.records);
  let armed = true;
  storage.records.commit = async (input) => {
    const delivered = input.edits.some(
      (edit) => "replace" in edit && (edit.replace as { status?: string } | undefined)?.status === status,
    );
    if (armed && delivered) {
      armed = false;
      throw new Error("storage unavailable");
    }
    return commit(input);
  };
};

test("a plan whose delivered status failed to save becomes uncertain and is never posted again", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  failNextDeliveredSave(storage);
  await drain(3);
  expect(posts).toEqual([opening]);
  const plan = await deliveryJournal(storage).read(planStepIds((await inbound())!, requestId).plan);
  expect(plan).toMatchObject({ status: "uncertain", error: "delivery_uncertain", workerId: running.runId });
  finish("completed");
  await drain(4);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test("a plan whose delivered status failed to save becomes uncertain even after approval is revoked", async () => {
  const { ctx, storage, state, posts, transport, drain, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  failNextDeliveredSave(storage);
  const post = transport.post;
  transport.post = async (input) => {
    const result = await post(input);
    state.refusal = "target_unavailable";
    return result;
  };
  await drain(3);
  const event = (await inbound())!;
  expect(event).toMatchObject({ status: "failed", diagnostic: "target_unavailable" });
  const id = planStepIds(event, requestId).plan;
  expect(await deliveryJournal(storage).read(id)).toMatchObject({ status: "sending" });

  // The gateway's next pass recovers it, although the request no longer reaches the plan.
  const { record } = await readConnection(storage);
  await writeConnection(storage, record, running);
  const controller = new AbortController();
  Object.assign(ctx, {
    account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
    events: {
      emit: async () => {
        if ((await deliveryJournal(storage).read(id))?.status === "uncertain") controller.abort();
        return { errors: [], delivered: 0 };
      },
    },
  });
  const timeout = setTimeout(() => controller.abort(), 5000);
  await outboundWorker(ctx, running, transport, controller.signal);
  clearTimeout(timeout);
  expect(await deliveryJournal(storage).read(id)).toMatchObject({ status: "uncertain", error: "delivery_uncertain" });
  expect(posts).toEqual([opening]);
});

test("a reply whose delivered status failed to save becomes uncertain and is never posted again", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = toolFirst("").slice(0, 2);
  await drain(2);
  failNextDeliveredSave(storage);
  finish("completed", toolFirst("The build is green again."));
  await drain(4);
  expect(posts).toEqual(["The build is green again."]);
  const event = (await inbound())!;
  expect(event).toMatchObject({ status: "uncertain", diagnostic: "delivery_uncertain" });
  expect(await deliveryJournal(storage).read(replyId(event))).toMatchObject({ status: "uncertain" });
});

test("a multipart segment whose delivered status failed to save becomes uncertain and is never posted again", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = toolFirst("").slice(0, 2);
  await drain(2);
  failNextDeliveredSave(storage);
  finish("completed", toolFirst("The build is green again."));
  await drain(4);
  expect(posts).toEqual(["The build is green again."]);
  const event = (await inbound())!;
  expect(event).toMatchObject({ status: "uncertain", diagnostic: "delivery_uncertain" });
  const segment = planReplySegments(event.conversationId, requestId, "The build is green again.")[0]!;
  expect(await deliveryJournal(storage).read(segment.id)).toMatchObject({ status: "uncertain" });
});

test("an uncertain plan never holds back the answer", async () => {
  const { state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  const post = transport.post;
  transport.post = async () => ({ kind: "uncertain" });
  await drain(2);
  transport.post = post;
  finish("completed");
  await drain(4);
  expect(posts).toEqual(["The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test.each([
  "confirm",
  "abandon",
] as const)("an answer that repeats an uncertain plan waits until someone resolves the plan (%s)", async (decision) => {
  const { storage, state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "step-finish" });
  const post = transport.post;
  // Slack accepted the plan, but its response was lost.
  transport.post = async ({ text }) => {
    posts.push(text);
    return { kind: "uncertain" };
  };
  await drain(2);
  transport.post = post;
  finish("completed", state.messages);
  await drain(4);
  expect(posts).toEqual([opening]);
  const planId = planStepIds((await inbound())!, requestId).plan;
  expect(await inbound()).toMatchObject({ status: "uncertain", waitingForDeliveryId: planId });
  const journal = deliveryJournal(storage);
  const plan = (await journal.read(planId))!;
  await resolveDelivery(
    journal,
    plan.id,
    plan.revision,
    decision === "confirm" ? { kind: "confirm", messageId: "1710000010.000002" } : { kind: "abandon" },
  );
  await drain(4);
  // Either way the plan may be in Slack, so it is never sent again. After an abandoned plan, the
  // conversation shows that the answer may not have arrived.
  expect(posts).toEqual([opening]);
  expect(await inbound()).toMatchObject(
    decision === "confirm" ? { status: "completed" } : { status: "failed", diagnostic: "delivery_abandoned" },
  );
});

test.each([
  "multipart",
  "stream",
] as const)("a plan confirmed while the answer retries never changes the answer (%s)", async (replyMode) => {
  const { storage, state, posts, actions, transport, hooks, drain, finish, inbound } = await setup({ replyMode });
  await drain(2);
  state.messages = planned;
  const post = transport.post;
  transport.post = async () => ({ kind: "uncertain" });
  await drain(2);
  transport.post = post;
  let limited = true;
  transport.post = async (input) => (limited ? { kind: "rateLimited", retryAfterMs: 1 } : post(input));
  hooks.stream = async () => (limited ? { kind: "rateLimited", retryAfterMs: 1 } : undefined);
  finish("completed");
  await drain(3);
  const journal = deliveryJournal(storage);
  const plan = (await journal.read(planStepIds((await inbound())!, requestId).plan))!;
  await resolveDelivery(journal, plan.id, plan.revision, { kind: "confirm", messageId: "1710000010.000002" });
  limited = false;
  // Move past the retry backoff.
  setSystemTime(new Date(Date.now() + 5_000));
  await drain(4);
  setSystemTime();
  const sent = [...posts, ...actions.flatMap((action) => ("text" in action ? [action.text] : []))];
  expect(sent).toEqual(["The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test.each([
  "post",
  "multipart",
  "stream",
] as const)("a session lost while its answer waits to retry withdraws the answer and notes below the plan (%s)", async (mode) => {
  const replyMode = mode === "post" ? undefined : mode;
  const { storage, state, posts, actions, transport, hooks, drain, finish, inbound } = await setup({ replyMode });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const post = transport.post;
  transport.post = async (input) =>
    input.text === opening || input.text === planStoppedNote
      ? post(input)
      : { kind: "rateLimited", retryAfterMs: 60_000 };
  hooks.stream = async () => ({ kind: "rateLimited", retryAfterMs: 60_000 });
  finish("completed");
  await drain(3);
  state.refusal = "expired_submission_key";
  await drain(3);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(actions).toEqual([]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "expired_submission_key" });
  const event = (await inbound())!;
  const first =
    (await deliveryJournal(storage).read(replyId(event))) ??
    (await deliveryJournal(storage).read(
      Bun.CryptoHasher.hash("sha256", JSON.stringify([event.conversationId, requestId, 0]), "hex"),
    ));
  expect(first).toMatchObject({ status: "abandoned", error: "superseded" });
});

test("an answer in its own message keeps a first sentence that matches the plan", async () => {
  const { state, posts, drain, finish } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish("completed", [
    ...planned,
    { id: "answer", role: "assistant", parts: [{ type: "text", text: `${opening} It is assigned to Sam.` }] },
  ]);
  await drain(4);
  expect(posts).toEqual([opening, `${opening} It is assigned to Sam.`]);
});

test.each([
  "post",
  "multipart",
  "stream",
] as const)("a retried answer is the one first chosen, even when the transcript later lacks it (%s)", async (mode) => {
  const replyMode = mode === "post" ? undefined : mode;
  const { state, posts, actions, transport, hooks, drain, finish, inbound } = await setup({ replyMode });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const post = transport.post;
  let limited = true;
  transport.post = async (input) =>
    limited && input.text !== opening ? { kind: "rateLimited", retryAfterMs: 1 } : post(input);
  hooks.stream = async () => (limited ? { kind: "rateLimited", retryAfterMs: 1 } : undefined);
  finish("completed");
  await drain(3);
  limited = false;
  state.messages = planned;
  setSystemTime(new Date(Date.now() + 5_000));
  await drain(4);
  setSystemTime();
  const sent = [...posts, ...actions.flatMap((action) => ("text" in action ? [action.text] : []))];
  expect(sent).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test("an answer too long to save whole is shortened to the largest reply format", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const long = {
    id: "answer",
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: "b".repeat(300_000) }],
  };
  // The decided answer is kept in file storage, never inline in its record.
  const commit = storage.records.commit.bind(storage.records);
  const decisions: { id: string; replace?: { [key: string]: unknown } }[] = [];
  storage.records.commit = (group) => {
    decisions.push(...group.edits.filter((edit) => "replace" in edit && edit.id.includes("reply-answer/")));
    return commit(group);
  };
  finish("completed", [...planned, long]);
  await drain(4);
  expect(decisions).toHaveLength(1);
  expect(decisions[0]?.replace?.$asset).toBeTruthy();
  expect(JSON.stringify(decisions[0]?.replace)).not.toContain("bbbb");
  expect((decisions[0]?.replace as { size: number }).size).toBeLessThanOrEqual(maxSlackReplyLength);
  // The request's final status removes the decision and its file.
  expect((await inbound())?.status).toBe("completed");
  const id = decisions[0]!.id;
  expect(await storage.records.deletion(id)).toBeDefined();
  expect(await storage.records.get(id)).toBeUndefined();
  expect(posts.length).toBeGreaterThan(2);
  expect(posts.at(-1)?.endsWith("…")).toBe(true);
});

test.each([
  "multipart",
  "stream",
] as const)("a session lost after part of the answer posted still notes below the plan (%s)", async (replyMode) => {
  const { state, posts, actions, transport, hooks, drain, finish, inbound } = await setup({ replyMode });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const post = transport.post;
  let sent = 0;
  transport.post = async (input) =>
    input.text === opening || input.text === planStoppedNote || sent++ === 0
      ? post(input)
      : { kind: "rateLimited", retryAfterMs: 60_000 };
  hooks.stream = async (action) =>
    action.kind === "start" ? undefined : { kind: "rateLimited", retryAfterMs: 60_000 };
  const long = `${"a".repeat(2900)}\n\n${"b".repeat(200)}`;
  finish("completed", [...planned, { id: "answer", role: "assistant", parts: [{ type: "text", text: long }] }]);
  await drain(3);
  expect(posts.length + actions.length).toBe(2);
  state.refusal = "expired_submission_key";
  await drain(3);
  expect(posts.at(-1)).toBe(planStoppedNote);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "expired_submission_key" });
});

test("a quiet answer below a posted plan notes that no answer followed", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  finish("completed");
  state.messages = answered;
  await drain(4);
  const followUp = {
    ...root,
    kind: "message" as const,
    text: "rerun it",
    eventId: "Ev-quiet",
    messageTs: "1710000005.000001",
  };
  await acceptInbound(storage, followUp);
  await drain(3);
  const second = state.receipt!.requestId;
  const turn = (parts: Messages[number]["parts"]): Messages => [
    ...answered,
    prompt(second),
    { id: "rerun", role: "assistant", parts },
  ];
  state.messages = turn([
    { type: "text", text: "I will rerun it." },
    { type: "tool", tool: "shell" },
  ]);
  await drain(3);
  expect(posts.at(-1)).toBe("I will rerun it.");
  state.messages = [
    ...state.messages,
    { id: "quiet", role: "assistant", parts: [{ type: "text", text: "NO_SLACK_REPLY" }] },
  ];
  state.receipt = { ...state.receipt!, status: "completed", assistantMessageIds: ["rerun", "quiet"] };
  await drain(4);
  expect(posts.slice(-2)).toEqual(["I will rerun it.", planStoppedNote]);
  const stored = (await readInbound(storage, inboundId(followUp))).value;
  expect(stored).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
  expect((await inbound())?.status).toBe("completed");
});

test("a long unsettled opening is remembered by digest, so its record stays small", async () => {
  const { storage, state, drain, inbound } = await setup();
  await drain(2);
  state.messages = [
    prompt(requestId),
    { id: "opening", role: "assistant", parts: [{ type: "text", text: "a".repeat(300_000) }] },
  ];
  await drain(2);
  const planId = planStepIds((await inbound())!, requestId).plan;
  const saved = await storage.records.get(projectRecordId(storage.records.projectId, `reply-plan-opening/${planId}`));
  // Storage refuses a record this large, so the opening could never settle by waiting.
  expect(saved).toBeDefined();
  expect(JSON.stringify(saved?.value).length).toBeLessThan(200);
});

test("the answer below a plan comes from one transcript read", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  await drain(2);
  finish(
    "completed",
    spoken({ type: "text", text: opening }, { type: "reasoning", text: "" }, { type: "text", text: "Nothing to fix." }),
  );
  await drain(1);
  // A second read in the same pass would see a transcript without the answer.
  state.nextReads = [state.messages, planned];
  await drain(4);
  expect(posts).toEqual([opening, "Nothing to fix."]);
  expect((await inbound())?.status).toBe("completed");
});

test.each([
  "same message",
  "separate message",
] as const)("a plan followed by reasoning and no answer notes that no answer followed (%s)", async (shape) => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  const plan: Messages[number]["parts"] = [{ type: "text", text: opening }, { type: "step-finish" }];
  state.messages = spoken(...plan);
  await drain(2);
  const thinking = { type: "reasoning" as const, text: "Checking the build" };
  finish(
    "completed",
    shape === "same message"
      ? spoken({ type: "text", text: opening }, thinking)
      : [...spoken(...plan), { id: "think", role: "assistant", parts: [thinking] }],
  );
  await drain(4);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test("a session lost before a stream's stop is accepted notes below the plan", async () => {
  const { state, posts, actions, hooks, drain, finish, inbound } = await setup({ replyMode: "stream" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  hooks.stream = async (action) => (action.kind === "stop" ? { kind: "rateLimited", retryAfterMs: 60_000 } : undefined);
  finish("completed");
  await drain(3);
  expect(actions.map(({ kind }) => kind)).toEqual(["start"]);
  state.refusal = "expired_submission_key";
  await drain(3);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "expired_submission_key" });
});

test("a transcript that lost its request metadata still never repeats the plan", async () => {
  const { state, posts, drain, finish } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  await drain(2);
  const [, ...rest] = spoken(
    { type: "text", text: opening },
    { type: "reasoning", text: "" },
    { type: "text", text: "Nothing to fix." },
  );
  finish("completed", [{ ...prompt(requestId), sender: undefined }, ...rest]);
  await drain(4);
  expect(posts).toEqual([opening, "Nothing to fix."]);
});

test("an abandoned plan the agent kept working past, with no answer, gets the stopped note", async () => {
  const { storage, state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  const post = transport.post;
  transport.post = async ({ text }) => {
    posts.push(text);
    return { kind: "uncertain" };
  };
  await drain(2);
  transport.post = post;
  finish("completed", spoken({ type: "text", text: opening }, { type: "reasoning", text: "Checking" }));
  await drain(4);
  const journal = deliveryJournal(storage);
  const plan = (await journal.read(planStepIds((await inbound())!, requestId).plan))!;
  await resolveDelivery(journal, plan.id, plan.revision, { kind: "abandon" });
  await drain(4);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test("a shortened plan the agent kept working past, with no answer, never posts its rest as the answer", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  const long = `${"a".repeat(3100)}.`;
  await drain(2);
  state.messages = spoken({ type: "text", text: long }, { type: "reasoning", text: "" });
  await drain(2);
  finish("completed", spoken({ type: "text", text: long }, { type: "reasoning", text: "Checking" }));
  await drain(4);
  expect(posts).toEqual([`${"a".repeat(2999)}…`, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test.each([
  "post",
  "multipart",
  "stream",
] as const)("an uncertain plan never holds back the rest of an answer written in the same message (%s)", async (mode) => {
  const { state, posts, actions, transport, drain, finish, inbound } = await setup({
    replyMode: mode === "post" ? undefined : mode,
  });
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  const post = transport.post;
  transport.post = async ({ text }) => {
    posts.push(text);
    return { kind: "uncertain" };
  };
  await drain(2);
  transport.post = post;
  finish(
    "completed",
    spoken({ type: "text", text: opening }, { type: "reasoning", text: "" }, { type: "text", text: "Nothing to fix." }),
  );
  await drain(4);
  const sent = [...posts, ...actions.flatMap((action) => ("text" in action ? [action.text] : []))];
  expect(sent).toEqual([opening, "Nothing to fix."]);
  expect((await inbound())?.status).toBe("completed");
});

test("an opening that never reached Slack is not posted as the answer when the agent worked past it", async () => {
  const { state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "reasoning", text: "" });
  const post = transport.post;
  transport.post = async () => ({ kind: "rateLimited", retryAfterMs: 60_000 });
  await drain(2);
  transport.post = post;
  finish("completed", spoken({ type: "text", text: opening }, { type: "reasoning", text: "Checking" }));
  await drain(4);
  expect(posts).toEqual([]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test("a stopped note never gets an answer below it when the transcript later shows one", async () => {
  const { storage, state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  const post = transport.post;
  transport.post = async ({ text }) => {
    posts.push(text);
    return { kind: "uncertain" };
  };
  finish("completed", planned);
  await drain(4);
  transport.post = post;
  expect(posts).toEqual([opening, planStoppedNote]);
  const noteId = planStepIds((await inbound())!, requestId).stoppedNote;
  expect(await inbound()).toMatchObject({ status: "uncertain", waitingForDeliveryId: noteId });
  const journal = deliveryJournal(storage);
  const note = (await journal.read(noteId))!;
  await resolveDelivery(journal, note.id, note.revision, { kind: "confirm", messageId: "1710000010.000003" });
  state.messages = answered;
  await drain(4);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test("a completed request without an answer notes below its plan that it stopped", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish("completed", planned);
  await drain(4);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "missing_reply" });
});

test("an answer already journaled never gets a stopped note when the transcript later lacks it", async () => {
  const { storage, state, posts, transport, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  const post = transport.post;
  transport.post = async (input) => {
    await post(input);
    return { kind: "uncertain" };
  };
  finish("completed");
  await drain(2);
  const event = (await inbound())!;
  const journal = deliveryJournal(storage);
  const answerId = `slack-reply-${event.id}-${event.generation}`;
  const answer = (await journal.read(answerId))!;
  expect(answer.status).toBe("uncertain");
  await resolveDelivery(journal, answerId, answer.revision, { kind: "confirm", messageId: "1710000011.000001" });
  transport.post = post;
  state.messages = planned;
  await drain(3);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test("a session deleted after its plan posted still notes that it stopped", async () => {
  const { state, posts, drain, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  state.refusal = "expired_submission_key";
  await drain(3);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "expired_submission_key" });
});

test("a lookup that fails without a refusal keeps the stopped note for a later pass", async () => {
  const { state, posts, drain, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  // The session is gone, then the approval lookup loses its command connection.
  let calls = 0;
  state.refusal = () => {
    if (calls++ === 0) return "expired_submission_key";
    throw new Error("Commands are disconnected.");
  };
  await drain(1);
  expect(posts).toEqual([opening]);
  expect((await inbound())?.status).toBe("submitted");
  state.refusal = "expired_submission_key";
  await drain(2);
  expect(posts).toEqual([opening, planStoppedNote]);
  expect(await inbound()).toMatchObject({ status: "failed", diagnostic: "expired_submission_key" });
});

test("losing the gateway while authorizing the answer leaves it for the next worker", async () => {
  const { state, posts, hooks, gateway, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  hooks.beforeWrite = async () => {
    gateway.up = false;
  };
  finish("completed");
  await drain(2);
  expect(posts).toEqual([opening]);
  hooks.beforeWrite = async () => {};
  gateway.up = true;
  await drain(3, { ...running, runId: "replacement" });
  expect(posts).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test("the stopped note uses its own journal entry, so a restart never repeats it", async () => {
  const { storage, state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  finish("failed", planned);
  await drain(3);
  await drain(3, { ...running, runId: "restarted" });
  expect(posts).toEqual([opening, planStoppedNote]);
  const note = await deliveryJournal(storage).read(planStepIds((await inbound())!, requestId).stoppedNote);
  expect(note?.status).toBe("delivered");
});

test("text an opening gains after it posted is still part of the answer", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  try {
    setSystemTime(new Date("2026-12-16T12:00:00Z"));
    await drain(2);
    state.messages = spoken({ type: "text", text: "I will check CI." });
    await drain(2);
    setSystemTime(new Date("2026-12-16T12:01:00Z"));
    await drain(2);
    expect(posts).toEqual(["I will check CI."]);
    // The same text grows after it settled by waiting, and reasoning follows.
    finish(
      "completed",
      spoken({ type: "text", text: "I will check CI. CI is green." }, { type: "reasoning", text: "" }),
    );
    await drain(4);
    expect(posts).toEqual(["I will check CI.", "CI is green."]);
    expect((await inbound())?.status).toBe("completed");
  } finally {
    setSystemTime();
  }
});

const toolFirst = (answer: string): Messages => [
  prompt(requestId),
  { id: "opening", role: "assistant", parts: [{ type: "tool", tool: "shell" }] },
  { id: "answer", role: "assistant", parts: [{ type: "text", text: answer }] },
];

test("an answer without a plan comes from one transcript read", async () => {
  const { state, posts, drain, finish, inbound } = await setup();
  await drain(2);
  state.messages = toolFirst("").slice(0, 2);
  await drain(2);
  finish("completed", toolFirst("The build is green again."));
  await drain(1);
  // A second read in the same pass would see a transcript without the answer.
  state.nextReads = [state.messages, toolFirst("").slice(0, 2)];
  await drain(4);
  expect(posts).toEqual(["The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test("a multipart answer without a plan keeps its first text across retries", async () => {
  const { state, posts, hooks, gateway, drain, finish, inbound } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = toolFirst("").slice(0, 2);
  await drain(2);
  const first = `${"x".repeat(2900)}\n\n${"x".repeat(2900)}`;
  finish("completed", toolFirst(first));
  // After the first part posts, the gateway drops and the transcript changes.
  hooks.beforeWrite = async () => {
    if (posts.length !== 1) return;
    gateway.up = false;
    state.messages = toolFirst(`${"y".repeat(1000)}\n\n${"y".repeat(5000)}`);
  };
  await drain(4);
  expect(posts).toHaveLength(1);
  gateway.up = true;
  hooks.beforeWrite = async () => {};
  await drain(4);
  expect(posts.join("")).not.toContain("y");
  expect(posts.join("")).toBe(first);
  expect((await inbound())?.status).toBe("completed");
});

test("the first Supervisor reply clears the working reaction", async () => {
  const { ctx, state, posts, drain, finish, cleared } = await setup();
  let stopped = false;
  Object.assign(ctx, {
    stopWorking: () => {
      stopped = true;
    },
  });
  await drain(2);
  state.messages = planned;
  await drain(2);
  expect(posts).toEqual([opening]);
  expect(cleared).toContain(inboundId(root));
  expect(stopped).toBeTrue();
  finish("completed");
  await drain(4);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect(cleared.length).toBeGreaterThan(0);
});

test.each([
  "plan",
  "multipart",
])("an uncertain write after the first %s post can clear another owner's status", async (mode) => {
  const { ctx, state, posts, transport, drain, finish } = await setup({ replyMode: "multipart" });
  const posted: boolean[] = [];
  Object.assign(ctx, {
    stopWorking: (_event: unknown, maybePosted: boolean) => {
      if (maybePosted) posted.push(true);
    },
  });
  await drain(2);
  if (mode === "plan") {
    state.messages = planned;
    await drain(2);
    finish("completed");
  } else {
    state.messages = toolFirst("").slice(0, 2);
    await drain(2);
    finish("completed", toolFirst(`${"x".repeat(2900)}\n\n${"y".repeat(2900)}`));
  }
  const post = transport.post;
  transport.post = async (input) => (posts.length ? { kind: "uncertain" } : post(input));
  await drain(4);
  expect(posts).toHaveLength(1);
  expect(posted).toHaveLength(2);
});

test("abandoning an uncertain plan while running does not restore working status", async () => {
  const { ctx, state, drain, storage, inbound, transport } = await setup();
  await drain(2);
  state.messages = planned;
  transport.post = async () => ({ kind: "uncertain" });
  await drain(2);
  const journal = deliveryJournal(storage);
  const plan = (await journal.read(planStepIds((await inbound())!, requestId).plan))!;
  await resolveDelivery(journal, plan.id, plan.revision, { kind: "abandon" });
  let restored = false;
  Object.assign(ctx, {
    workingIds: new Set(),
    restoreOwner: () => {
      restored = true;
    },
  });
  await drain();
  expect(restored).toBeFalse();
  expect((await inbound())?.status).toBe("submitted");
});

test("receipt recovery never skips a missing intermediate tool or a standalone tool", () => {
  const a: Messages[number] = { role: "assistant", id: "a", parts: [{ type: "reasoning", text: "thinking" }] };
  const c: Messages[number] = {
    role: "assistant",
    id: "c",
    parts: [
      { type: "text", text: "Progress." },
      { type: "tool", tool: "shell" },
    ],
  };
  expect(earlyPlanText(requestId, [prompt(requestId), a, c], undefined, false, ["a", "b", "c"])).toBeUndefined();
  expect(earlyPlanText(requestId, [a, c], undefined, false, ["a", "b", "c"])).toBeUndefined();
  expect(
    earlyPlanText(requestId, [a, { role: "tool", id: "b", parts: [] }, c], undefined, false, ["a", "c"]),
  ).toBeNull();
});

test.each([true, false])("Slack keeps opening and final fragments across steps (tool %s)", async (tool) => {
  const { posts, drain, finish } = await setup();
  await drain(2);
  finish(
    "completed",
    spoken(
      { type: "text", text: opening },
      ...(tool
        ? [
            { type: "tool" as const, tool: "shell" },
            { type: "text" as const, text: "Progress." },
          ]
        : []),
      { type: "step-finish" },
      { type: "text", text: "Do" },
      { type: "text", text: "ne." },
    ),
  );
  await drain(4);
  expect(posts).toEqual([opening, "Done."]);
});

test.each([
  opening,
  `${opening} Done.`,
])("a separate final step starting with the opening keeps its meaning (%s)", async (answer) => {
  const { posts, drain, finish, state } = await setup();
  await drain(2);
  state.messages = spoken({ type: "text", text: opening }, { type: "step-finish" });
  await drain(2);
  finish("completed", spoken({ type: "text", text: opening }, { type: "step-finish" }, { type: "text", text: answer }));
  await drain(4);
  expect(posts).toEqual(answer === opening ? [opening] : [opening, answer]);
});

test.each([
  "early",
  "completed",
  "standalone",
])("a tool-ending request shows its opening and stopped note (%s)", async (mode) => {
  const { state, drain, finish, posts } = await setup();
  await drain(2);
  state.messages = planned;
  if (mode === "early") await drain(2);
  finish(
    "completed",
    mode === "standalone"
      ? [
          prompt(requestId),
          { role: "assistant", id: "opening", parts: [{ type: "text", text: opening }] },
          { role: "tool", id: "tool", parts: [] },
        ]
      : planned,
  );
  state.receipt = { ...state.receipt!, assistantMessageIds: ["opening"] };
  await drain(4);
  expect(posts).toEqual([opening, planStoppedNote]);
});

test.each([
  true,
  false,
])("an oversized opening cannot hide or duplicate the final step (identical %s)", async (same) => {
  const { state, drain, finish, posts } = await setup();
  const long = "x".repeat(same ? 3100 : 6100);
  const parts: Messages[number]["parts"] = [{ type: "text", text: long }, { type: "step-finish" }];
  await drain(2);
  state.messages = spoken(...parts);
  await drain(2);
  finish("completed", spoken(...parts, { type: "text", text: same ? long : "Done." }));
  await drain(4);
  expect(posts).toEqual([`${long.slice(0, 2999)}…`, ...(same ? [] : ["Done."])]);
});

test("a broadcast reply continues Supervisor once and respects mentions only", async () => {
  const { storage, state, drain, finish, posts } = await setup();
  await drain(2);
  finish("completed");
  await drain(4);
  const event: SlackMessage = {
    ...root,
    kind: "message",
    eventId: "Ev456",
    messageTs: "1710000004.000001",
    text: "What changed?",
  };
  await writeBinding(storage, { ...binding, mentionsOnly: true });
  expect(await acceptInbound(storage, event)).toBe("ignored");
  await writeBinding(storage, binding);
  expect(await acceptInbound(storage, event)).toBe("persisted");
  expect(await acceptInbound(storage, { ...event, eventId: "Ev457" })).toBe("persisted");
  await drain(3);
  expect(state.receipt?.requestId).toBe("native-session:2");
  expect(state.prompts[1]).toEndWith("What changed?");
  state.messages = [
    ...answered,
    prompt("native-session:2"),
    { id: "updated", role: "assistant", parts: [{ type: "text", text: "Updated the test." }] },
  ];
  state.receipt = { ...state.receipt!, status: "completed", assistantMessageIds: ["updated"] };
  await drain(5);
  expect(state.prompts).toHaveLength(2);
  expect(posts.filter((text) => text === "Updated the test.")).toHaveLength(1);
});

test.each(["app_mention", "message"] as const)("a direct thread mention cannot finish quietly (%s)", async (kind) => {
  const { storage, state, drain, finish, posts } = await setup();
  await drain(2);
  finish("completed");
  await drain(4);
  const event = { ...root, kind, eventId: "Ev456", messageTs: "1710000004.000001", text: "<@U999> what changed?" };
  await acceptInbound(storage, event);
  await drain(3);
  state.messages = [
    ...answered,
    prompt("native-session:2"),
    { id: "quiet", role: "assistant", parts: [{ type: "text", text: "NO_SLACK_REPLY" }] },
  ];
  state.receipt = { ...state.receipt!, status: "completed", assistantMessageIds: ["quiet"] };
  await drain(4);
  expect(posts).not.toContain("NO_SLACK_REPLY");
  expect((await readInbound(storage, inboundId(event))).value).toMatchObject({
    status: "failed",
    diagnostic: "missing_reply",
  });
});

test("session loss after an explicit file answer does not post a stopped note", async () => {
  const { storage, state, drain, finish, posts, inbound } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const current = await readInbound(storage, inboundId(root));
  const text = JSON.stringify({ message: "See screenshot", files: [{ name: "shot.png", data: "YQ==" }] });
  await save(
    storage,
    current.record,
    { ...current.value!, replyFiles: true, customReplyDigest: Bun.CryptoHasher.hash("sha256", text, "hex") },
    await stageDeliveryPayload(storage, text),
  );
  failNextDeliveredSave(storage, "completed");
  finish("completed");
  await drain(2);
  expect((await inbound())?.status).toBe("replying");
  state.refusal = "expired_submission_key";
  await drain(3);
  expect(posts).toEqual([opening, "See screenshot"]);
});

test.each(["repeat", "temporary failure"])("a file-only draft survives a transcript %s", async (mode) => {
  const { ctx, storage, state, drain, finish, posts, inbound, transport } = await setup({ replyMode: "multipart" });
  await drain(2);
  state.messages = planned;
  await drain(2);
  const files = await stageFiles(storage);
  const answer = mode === "repeat" ? opening : "The build is green again.";
  const uploads: unknown[] = [];
  const post = transport.post;
  transport.post = async (request) => {
    uploads.push(request.files);
    return post(request);
  };
  const get = ctx.sessions.getConversation;
  if (mode === "temporary failure")
    ctx.sessions.getConversation = async () => {
      ctx.sessions.getConversation = get;
      throw new Error("temporarily unavailable");
    };
  finish("completed", [...planned, { id: "answer", role: "assistant", parts: [{ type: "text", text: answer }] }]);
  await drain(5);
  expect(posts).toEqual([opening, answer]);
  expect(uploads).toEqual([files]);
  expect((await inbound())?.status).toBe("completed");
});

async function stageFiles(storage: CommandContext["storage"]) {
  const current = await readInbound(storage, inboundId(root));
  const files = [{ name: "shot.png", data: "YQ==" }];
  const text = JSON.stringify({ files });
  await save(
    storage,
    current.record,
    { ...current.value!, replyFiles: true, customReplyDigest: Bun.CryptoHasher.hash("sha256", text, "hex") },
    await stageDeliveryPayload(storage, text),
  );
  return files;
}

for (const staged of [true, false]) {
  test.each([
    "post",
    "multipart",
    "stream",
  ] as const)(`an unchanged early answer shares files staged ${staged ? "before" : "after"} the early pass (%s)`, async (mode) => {
    const { storage, state, drain, finish, inbound, transport, posts } = await setup({
      replyMode: mode === "post" ? undefined : mode,
    });
    await drain(2);
    state.messages = spoken({ type: "text", text: "The answer is 42." }, { type: "step-finish" });
    if (!staged) await drain(2);
    const files = await stageFiles(storage);
    if (staged) await drain(2);
    const uploads: unknown[] = [];
    const post = transport.post;
    transport.post = async (request) => {
      uploads.push(request.files);
      return post(request);
    };
    finish("completed", state.messages);
    await drain(4);
    expect(uploads).toEqual([files]);
    expect(posts).toEqual(staged ? ["The answer is 42."] : ["The answer is 42.", "The answer is 42."]);
    expect((await inbound())?.status).toBe("completed");
  });
}

async function reactionFixture(kind: "Supervisor" | "new" | "existing") {
  const fixture = await setup({
    replyMode: "multipart",
    session: kind === "Supervisor" ? undefined : kind,
  });
  const { ctx, storage, drain, state } = fixture;
  const targets: string[] = [];
  if (kind !== "Supervisor") {
    ctx.sessions.get = async () =>
      ({ id: "native-session", workspaceId: running.workspaceId, agent: "agent" }) as never;
    ctx.sessions.submissions = {
      get: async () => state.receipt,
      submit: async ({ key, target }) => {
        targets.push(target.kind);
        state.receipt = {
          key,
          projectId: ctx.projectId,
          requestId,
          sessionId: "native-session",
          deviceId: running.deviceId,
          status: "running",
          assistantMessageIds: [],
          audiencePartition: "",
        };
        return state.receipt;
      },
    };
  }
  await writeConnection(storage, (await readConnection(storage)).record, running);
  await drain(2);
  const subject = {
    kind: "session-request" as const,
    sessionId: "native-session",
    requestId,
    deviceId: running.deviceId,
  };
  const task = {
    ...ctx,
    invocation: { authority: { version: 1 as const, projectId: ctx.projectId, deviceId: running.deviceId, subject } },
  };
  const calls: unknown[] = [];
  reactionRoutes.set(ctx.projectId, slackRouter(ctx, calls).reactions);
  return { ...fixture, task, targets, calls };
}

test("threaded file posts retain the file receipt and authorize reactions only for their share", async () => {
  const { ctx, storage, state, drain, task: base, calls } = await reactionFixture("existing");
  state.messages = planned;
  await drain(2);
  const task = {
    ...base,
    workspaceId: running.workspaceId,
    workspaceFiles: { ...ctx.workspaceFiles!, readBytes: async () => Buffer.from("ok") },
    workspaces: {
      ...ctx.workspaces,
      listFiles: async () => ({ entries: [{ path: "log.txt", type: "file", size: 2 }], truncated: false }) as never,
    },
  };
  const controller = new AbortController();
  const uploadTs = "1710000030.000001";
  const worker = outboundWorker(
    ctx,
    running,
    {
      post: async ({ files }) => {
        expect(files).toEqual([{ name: "log.txt", data: "b2s=" }]);
        return { kind: "delivered", messageId: "F123", uploadTs };
      },
    },
    controller.signal,
  );
  try {
    const result = await post.run(task, { message: "Build log", files: ["log.txt"] });
    expect(result).toMatchObject({ receipt: "F123", messageTs: uploadTs });
    await react.run(task, { emoji: "eyes", messageTs: result.messageTs });
    await react.run(task, { emoji: "eyes", messageTs: result.messageTs, remove: true });
    const other = "1710000001.000002";
    await acceptInbound(storage, { ...root, eventId: "Ev456", messageTs: other, threadTs: other });
    await expect(react.run(task, { emoji: "eyes", messageTs: other })).rejects.toThrow("conversation");
    expect(calls).toMatchObject([
      { action: "add", messageTs: uploadTs },
      { action: "remove", messageTs: uploadTs },
    ]);
  } finally {
    controller.abort();
    await worker;
    reactionRoutes.delete(ctx.projectId);
  }
});

test.each([
  "Supervisor",
  "existing",
  "new",
] as const)("%s requests can react only in their thread without replacing the reply", async (kind) => {
  const { ctx, storage, drain, finish, posts, state, cleared, task, targets, calls } = await reactionFixture(kind);
  try {
    if (kind !== "Supervisor") expect(targets).toEqual([kind]);
    state.messages = planned;
    await drain(2);
    expect(cleared.length > 0).toBe(kind === "Supervisor");
    const other = "1710000001.000002";
    const followup = "1710000002.000003";
    await acceptInbound(storage, { ...root, eventId: "Ev456", messageTs: other, threadTs: other });
    await acceptInbound(storage, { ...root, eventId: "Ev789", messageTs: followup });
    await expect(react.run(task, { emoji: ":x:" })).rejects.toThrow("emoji");
    await expect(react.run(task, { emoji: "x", messageTs: other })).rejects.toThrow("conversation");
    await expect(react.run(task, { emoji: "x", messageTs: "1710000001.000009" })).rejects.toThrow("conversation");
    await react.run(task, { emoji: "white_check_mark" });
    await react.run(task, { emoji: "x", remove: true, messageTs: followup });
    const address = { account: "T123", conversation: "C123", thread: root.threadTs };
    expect(calls).toMatchObject([
      { address, operation: "reaction", action: "add", emoji: "white_check_mark", messageTs: root.messageTs },
      { address, operation: "reaction", action: "remove", emoji: "x", messageTs: followup },
    ]);
    for (const messageTs of [other, followup]) {
      const current = await readInbound(storage, inboundId({ ...root, messageTs }));
      await save(storage, current.record, { ...current.value!, status: "completed" });
    }
    finish("completed");
    await expect(react.run(task, { emoji: "x" })).rejects.toThrow("conversation");
    await drain(5);
    expect(posts).toContain("The build is green again.");
    await expect(react.run(task, { emoji: "x" })).rejects.toThrow("conversation");
  } finally {
    reactionRoutes.delete(ctx.projectId);
  }
});

test.each(["cancelled", "failed", "plan"] as const)("recovery cleans up Supervisor eyes after %s", async (end) => {
  const { storage, drain, finish, state } = await setup();
  await drain(2);
  const removals: string[] = [];
  const recover = () =>
    recoverReaction(
      storage,
      { teamId: root.teamId, generation: 1 },
      root.appId,
      { ...root, version: 1, generation: 1, kind: "checkReaction" },
      (event) => removals.push(event.id),
    );
  await recover();
  expect(removals).toEqual([]);
  if (end === "plan") state.messages = planned;
  else finish(end);
  await drain(2);
  await recover();
  expect(removals).toEqual([inboundId(root)]);
});

test("the provider receives working eyes for Supervisor even when native status succeeds", async () => {
  const { ctx, drain, finish } = await setup();
  const writes: unknown[] = [];
  const router = slackRouter(ctx, writes);
  Object.assign(ctx, router.callbacks);
  await drain(2);
  expect(writes).toContainEqual(
    expect.objectContaining({
      operation: "reaction",
      action: "add",
      emoji: "eyes",
      messageTs: root.messageTs,
      address: { account: "T123", conversation: "C123", thread: root.threadTs },
    }),
  );
  finish("cancelled");
  await drain(2);
  expect(writes).toContainEqual(
    expect.objectContaining({
      operation: "clearReaction",
      event: expect.objectContaining({ messageTs: root.messageTs }),
    }),
  );
});

function slackRouter(ctx: CommandContext, writes: unknown[]) {
  return providerTransport(
    {
      ...ctx,
      commands: {
        ...ctx.commands,
        execute: (async (command, input) => {
          if (command.id !== "deliver") return ctx.commands.execute(command, input);
          const request = (input.params as { request: import("./contracts").DeliveryRequest }).request;
          if (request.operation === "reaction" && !request.working) {
            const subject = {
              kind: "automation" as const,
              commandRef: "pstdio.channels.command.supervise",
              runId: "gateway-run",
              deviceId: running.deviceId,
            };
            const worker = {
              ...ctx,
              invocation: {
                authority: { version: 1 as const, projectId: ctx.projectId, deviceId: running.deviceId, subject },
              },
            };
            const allowed = await permit.run(worker, { id: request.id });
            if (!allowed) return { ok: true, status: "success", value: { kind: "accessDenied" } };
            writes.push(request);
            return { ok: true, status: "success", value: { kind: "delivered", messageId: request.messageTs } };
          }
          writes.push(request);
          return { ok: true, status: "success", value: true };
        }) as CommandContext["commands"]["execute"],
      },
    },
    running,
    {
      write: {
        ...commandRef({ id: "deliver", extensionId: "pstdio.channel-slack" }),
        extensionId: "pstdio.channel-slack",
      },
      info: {
        account: "T123",
        appId: "A123",
        features: ["working", "threads", "reactions"],
        workerId: "gateway-run",
        health: "verified",
      },
      inspect: async () => {
        throw new Error("unused");
      },
    },
  );
}

test("a rejected opening leaves eyes until the request ends", async () => {
  const { drain, transport, state, cleared, finish } = await setup();
  await drain(2);
  state.messages = planned;
  transport.post = async () => ({ kind: "rejected" });
  await drain(2);
  expect(cleared).toEqual([]);
  finish("failed");
  await drain(2);
  expect(cleared).toContain(inboundId(root));
});

test("a plan first sent at completion clears eyes before the answer is confirmed", async () => {
  const { drain, transport, finish, cleared, posts } = await setup();
  await drain(2);
  finish("completed");
  const send = transport.post;
  transport.post = async (input) =>
    input.text === opening ? send(input) : { kind: "rateLimited", retryAfterMs: 60000 };
  await drain(3);
  expect(posts).toEqual([opening]);
  expect(cleared).toContain(inboundId(root));
});

test("an opening clears eyes for messages already joined to the Supervisor request", async () => {
  const { storage, drain, state, cleared } = await setup();
  await drain(2);
  const joined = { ...root, eventId: "Ev222", messageTs: "1710000002.000003" };
  await acceptInbound(storage, joined);
  const entry = await readInbound(storage, inboundId(joined));
  await save(storage, entry.record, {
    ...entry.value!,
    joinedId: inboundId(root),
    requestId,
    sessionId: "native-session",
    status: "submitted",
  });
  state.messages = planned;
  await drain();
  expect(cleared).toContain(inboundId(joined));
});

test("recovery restores a Supervisor submission interrupted before its request ID was saved", async () => {
  const { ctx, storage, drain, state, inbound } = await setup();
  await drain();
  const submitting = await inbound();
  await drain();
  await save(storage, (await readInbound(storage, inboundId(root))).record, submitting!);
  const writes: unknown[] = [];
  Object.assign(ctx, slackRouter(ctx, writes).callbacks);
  await drain();
  expect(writes).toContainEqual(
    expect.objectContaining({
      operation: "restoreOwner",
      event: expect.objectContaining({ supervisor: true, messageTs: root.messageTs }),
    }),
  );
  expect((await inbound())?.requestId).toBe(requestId);
  expect(state.prompts).toHaveLength(1);
});

test("recovery keeps eyes on a message that joined after the opening plan", async () => {
  const { ctx, storage, state, drain } = await setup();
  await drain(2);
  state.messages = planned;
  await drain(2);
  const joined = { ...root, eventId: "Ev333", messageTs: "1710000003.000004" };
  await acceptInbound(storage, joined);
  await drain();
  const execute = ctx.commands.execute;
  ctx.commands.execute = (async (command, input) => {
    if (command.id === "external-receipt")
      return {
        ok: true,
        status: "success",
        value: { contractVersion: 1, runId: "external-key", status: "submitted", target: state.receipt },
      };
    return execute(command, input);
  }) as CommandContext["commands"]["execute"];
  await drain();
  expect((await readInbound(storage, inboundId(joined))).value?.joinedId).toBe(inboundId(root));
  const removed: string[] = [];
  await recoverReaction(
    storage,
    { teamId: root.teamId, generation: 1 },
    root.appId,
    { ...joined, version: 1, generation: 1, kind: "checkReaction" },
    (event) => removed.push(event.id),
  );
  expect(removed).toEqual([]);
});

test("Supervisor reload and a network drop before posting resume one accepted mention exactly once", async () => {
  const { ctx, state, posts, hooks, gateway, drain, finish, inbound, storage } = await setup();
  await drain(3);
  state.messages = planned;
  await drain(2);
  state.refusal = "command_not_found";
  ctx.extensions = {
    list: async () => ({ extensions: [{ extensionId: "pstdio.agents", enabled: true, status: "pending" }] }) as never,
    install: async () => {},
  };
  await drain();
  expect((await inbound())?.status).toBe("submitted");
  state.refusal = null;
  finish("completed");
  hooks.beforeWrite = async () => {
    gateway.up = false;
  };
  await drain(3);
  expect(posts).toEqual([opening]);
  await acceptInbound(storage, root);
  gateway.up = true;
  hooks.beforeWrite = async () => {};
  try {
    setSystemTime(new Date(Date.now() + 20 * 60_000));
    await drain(5, { ...running, generation: 2, deliveryGeneration: 1, runId: "restarted" });
  } finally {
    setSystemTime();
  }
  expect(state.prompts).toHaveLength(1);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});

test.each([
  "command_not_found",
  "extension_overloaded",
  "handler_threw",
])("provider %s preserves the certainty of posts and file requests", async (code) => {
  const { ctx } = await setup();
  ctx.commands.execute = async () => ({ ok: false, code, status: "rejected", reason: "unavailable" }) as never;
  const { transport } = providerTransport(ctx, running, {
    write: {
      ...commandRef({ id: "deliver", extensionId: "pstdio.channel-slack" }),
      extensionId: "pstdio.channel-slack",
    },
    info: {
      account: "T123",
      appId: "A123",
      features: ["threads", "files"],
      workerId: "gateway-run",
      health: "verified",
    },
    inspect: async () => {
      throw new Error("unused");
    },
  });
  const target = { teamId: "T123", channelId: "C123", generation: 1, threadTs: root.threadTs };
  expect(await transport.post({ target, text: "answer", authorize: async () => true })).toEqual({
    kind: code === "handler_threw" ? "uncertain" : "authorizationPending",
  });
  expect(await transport.slackFile?.({ target, eventId: "event", fileId: "F123" })).toEqual({ kind: "retry" });
});

test("a queued Supervisor thread post waits while policy verification reloads", async () => {
  const { ctx, task, storage, state, drain } = await reactionFixture("Supervisor");
  state.messages = planned;
  await drain(2);
  const execute = ctx.commands.execute;
  let busy = false;
  ctx.commands.execute = (async (ref, input) => {
    if (ref.id !== "external-policy") return execute(ref, input);
    if (busy) return { ok: false, status: "rejected", code: "extension_overloaded", reason: "busy" };
    return { ok: true, status: "success", value: { ...agentTarget, enabled: true, contractVersion: 1 } };
  }) as typeof ctx.commands.execute;
  try {
    const queued = await enqueuePost(task, { message: "Update" });
    const delivery = (await deliveryJournal(storage).read(queued.id))!;
    busy = true;
    expect(await postAllowed(ctx, delivery)).toBe("pending");
    busy = false;
    expect(await postAllowed(ctx, delivery)).toBe(true);
  } finally {
    reactionRoutes.delete(ctx.projectId);
  }
});

test("a missing Supervisor leaves independent conversations running and explains the pending request", async () => {
  const { ctx, state, drain, storage, inbound } = await setup();
  await drain(3);
  state.refusal = "command_not_found";
  ctx.extensions = { list: async () => ({ extensions: [] }) as never, install: async () => {} };
  const { agentTarget: _ignored, ...other } = binding;
  await writeBinding(storage, { ...other, channelId: "C456", harness: { harnessId: "agent" } });
  const message = {
    ...root,
    channelId: "C456",
    eventId: "Ev456",
    threadTs: "1710000001.000001",
    messageTs: "1710000001.000001",
  };
  const waiting = { ...message, channelId: root.channelId, eventId: "Ev457", text: "Second question" };
  expect(await acceptInbound(storage, waiting)).toBe("persisted");
  await acceptInbound(storage, message);
  let admissions = 0;
  let receipt: SessionSubmissionReceipt | null = null;
  ctx.sessions.submissions = {
    get: async () => receipt,
    submit: async ({ key }) => {
      admissions++;
      receipt = {
        key,
        projectId: ctx.projectId,
        deviceId: running.deviceId,
        sessionId: "second",
        requestId: "second:1",
        status: "running",
        assistantMessageIds: [],
      };
      return receipt;
    },
  };
  await drain(10);
  expect(admissions).toBe(1);
  expect((await readInbound(storage, inboundId(message))).value?.status).toBe("submitted");
  expect(await inbound()).toMatchObject({ status: "submitted", diagnostic: "target_unavailable" });
  expect((await readInbound(storage, inboundId(waiting))).value).toMatchObject({
    status: "queued",
    diagnostic: "target_unavailable",
  });
  state.refusal = null;
  await drain(2);
  expect((await inbound())?.diagnostic).toBeUndefined();
  expect((await readInbound(storage, inboundId(waiting))).value?.diagnostic).toBeUndefined();
  expect(state.prompts).toHaveLength(2);
  expect(state.prompts[1]).toEndWith("Second question");
});

test("a workspace hook interrupted by a harness reload keeps the accepted mention and posts exactly once", async () => {
  const { ctx, state, posts, drain, finish, inbound, storage } = await setup();
  const execute = ctx.commands.execute;
  let interrupted = false;
  ctx.commands.execute = (async (command, input) => {
    if (!interrupted && command.id === "external-start") {
      interrupted = true;
      return {
        ok: false,
        status: "failed",
        code: "handler_threw",
        error: { code: "extension_runtime_generation_stale", message: "reloading" },
      };
    }
    return execute(command, input);
  }) as CommandContext["commands"]["execute"];
  await drain(2);
  expect(interrupted).toBe(true);
  expect((await inbound())?.status).toBe("submitting");
  expect(state.prompts).toHaveLength(0);
  await acceptInbound(storage, root);
  await drain(3);
  state.messages = planned;
  await drain(2);
  finish("completed");
  await drain(5);
  expect(state.prompts).toHaveLength(1);
  expect(posts).toEqual([opening, "The build is green again."]);
  expect((await inbound())?.status).toBe("completed");
});
