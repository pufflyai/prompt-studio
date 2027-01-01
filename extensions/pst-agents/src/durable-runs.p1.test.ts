import { expect, setSystemTime, test } from "bun:test";
import { activityAnswers } from "./activity-answers";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { activityList, activityOpen, activitySubmit } from "./agent-ui";
import { runsStop } from "./history-commands";
import { runIndex } from "./indexes";
import { applyMemory } from "./memory";
import { plannerActivity, routineFixture } from "./routine.test-fixture";
import { routineIndex } from "./routine-indexes";
import { createRoutine, dispatchOccurrence, reconcileRoutine } from "./routines";
import { replyTarget } from "./run-thread";
import { refreshRun, retrySavedRun, wakeAgent } from "./runs";
import { planOpening } from "./supervisor-defaults";

test("Activity admission returns its receipt without navigating away from a later task draft", async () => {
  const f = await routineFixture();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    held.resolve();
    await release.promise;
    return submit(input);
  };
  const opened: unknown[] = [];
  f.ctx.navigation.open = (target) => {
    opened.push(target);
  };
  const prompt = " \tReview only this task.\r\n ";
  const pending = activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "activity-submit", prompt });
  await held.promise;
  release.resolve();
  expect(await pending).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(f.inputs[0]?.prompt).toBe(planOpening + prompt);
  expect(opened).toEqual([]);
});

test("recovers a lost durable admission response without creating another request", async () => {
  const f = await routineFixture();
  f.loseResponse();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  const repeated = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  expect(repeated.id).toBe(first.id);
  expect(repeated).toMatchObject({ status: "submitted", requestId: "r1", deviceId: "device" });
  expect(f.inputs).toHaveLength(1);
  expect(f.workspaces).toEqual([repeated.contextWorkspaceId!]);
  expect(f.inputs[0]?.target).toMatchObject({ workspaceId: repeated.contextWorkspaceId });
  await expect(wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Other work" })).rejects.toThrow();
});

test("Activity opens a lost-response receipt while Off, never the legacy reconciliation dialog", async () => {
  const f = await routineFixture();
  f.loseResponse();
  const run = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "open-recovery", prompt: "Check work" });
  expect(run.sessionId).toBeNull();
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  const opened: unknown[] = [];
  f.ctx.navigation.open = (target) => {
    opened.push(target);
  };
  f.ctx.sessions.get = async (id) => ({ id, title: "Recovered task" }) as never;
  await activityOpen.run(f.ctx, { agentId: f.agent.id, itemId: run.id });
  expect(opened).toMatchObject([
    { kind: "page", region: "side", open: "preview", resource: { id: "s1", type: "session" } },
  ]);
  expect(f.inputs).toHaveLength(1);
});

test("Activity opens the saved run for explicit durable recovery", async () => {
  const f = await routineFixture();
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Transport unavailable");
  };
  const run = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "unconfirmed", prompt: "Exact task" });
  const opened: unknown[] = [];
  f.ctx.navigation.open = (target) => {
    opened.push(target);
  };
  await activityOpen.run(f.ctx, { agentId: f.agent.id, itemId: run.id });
  expect(opened).toMatchObject([{ kind: "dialog", resource: { id: run.id } }]);
  expect(f.inputs).toHaveLength(0);
});

test("reads terminal evidence for the exact request rather than the latest session", async () => {
  const f = await routineFixture();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "one", prompt: "Check work" });
  expect(await refreshRun(f.ctx, first.id)).toMatchObject({ requestStatus: "running" });
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  expect(await refreshRun(f.ctx, first.id)).toMatchObject({ requestStatus: "completed", exitCause: "completed" });
  await wakeAgent(f.ctx, { agentId: f.agent.id, key: "two", prompt: "More work" });
  expect(f.inputs).toHaveLength(2);
});

test("records a host-proven pre-admission refusal and permits a fresh wake after repair", async () => {
  const f = await routineFixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    const error = new Error("Enable the configured harness.");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const request = { agentId: f.agent.id, key: "refused", prompt: "Check" };
  const refused = await wakeAgent(f.ctx, request);
  expect(refused).toMatchObject({ status: "refused", reason: "Enable the configured harness." });
  f.ctx.sessions.submissions.submit = submit;
  expect((await wakeAgent(f.ctx, request)).status).toBe("refused");
  expect((await wakeAgent(f.ctx, { ...request, key: "repaired" })).status).toBe("submitted");
});

test("retains established terminal evidence after the host session is deleted", async () => {
  const f = await routineFixture();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "first", prompt: "Check" });
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  await refreshRun(f.ctx, first.id);
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.get = async (input) => {
    if (input.key === receipt.key) throw new Error("expired_submission_key");
    return get(input);
  };
  expect((await wakeAgent(f.ctx, { agentId: f.agent.id, key: "second", prompt: "Next" })).status).toBe("submitted");
});

test("same-key callers share one outstanding admission and a refusal cannot outlive another attempt", async () => {
  const f = await routineFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let submissions = 0;
  f.ctx.sessions.submissions.submit = async () => {
    submissions++;
    entered.resolve();
    await release.promise;
    const error = new Error("Harness temporarily unavailable");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const request = { agentId: f.agent.id, key: "same-race", prompt: "Check" };
  const first = wakeAgent(f.ctx, request);
  await entered.promise;
  const second = wakeAgent(f.ctx, request);
  await Promise.resolve();
  // Another task does not wait for this admission.
  const other = wakeAgent(f.ctx, { ...request, key: "different" });
  release.resolve();
  const results = await Promise.all([first, second, other]);
  expect(submissions).toBe(2);
  expect(results.map((run) => run.status)).toEqual(["refused", "refused", "refused"]);
});

test("retry recovers the stored task and reuses the run folder after a lost request", async () => {
  const f = await routineFixture();
  const submit = f.ctx.sessions.submissions.submit;
  const observed: string[] = [];
  f.ctx.sessions.submissions.submit = async (input) => {
    if (input.target.kind === "new") observed.push(input.target.workspaceId);
    if (observed.length === 1) throw new Error("Transport disconnected before admission");
    return submit(input);
  };
  const saved = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "recover", prompt: "  Keep these words.  " });
  expect(saved.status).toBe("uncertain");
  const recovered = await retrySavedRun(f.ctx, saved.id, "manual");
  expect(recovered).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(observed).toEqual([saved.contextWorkspaceId!, saved.contextWorkspaceId!]);
  expect(f.inputs[0]?.prompt).toBe(`${planOpening}  Keep these words.  `);
  expect(f.workspaces).toHaveLength(1);
});

test("replaying a run cannot submit it again after receipt expiration", async () => {
  const f = await routineFixture();
  const request = { agentId: f.agent.id, key: "remember", prompt: "Check work" };
  const original = await wakeAgent(f.ctx, request);
  f.receipts.clear();
  expect(await wakeAgent(f.ctx, request)).toMatchObject({ requestId: original.requestId });
  expect(f.inputs).toHaveLength(1);
});

test("Activity replies reuse the thread session and workspace", async () => {
  const f = await routineFixture();
  const first = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "start-thread", prompt: "Start" });
  f.receipts.get(first.admissionKey!)!.status = "completed";

  const input = { agentId: f.agent.id, key: "reply-thread", prompt: "Continue", threadId: first.id };
  const reply = await activitySubmit.run(f.ctx, input);
  expect(reply.sessionId).toBe(first.sessionId);
  expect(f.inputs[1]?.target).toEqual({ kind: "existing", sessionId: first.sessionId! });
  expect(f.workspaces).toHaveLength(1);
  expect((await activitySubmit.run(f.ctx, input)).requestId).toBe(reply.requestId);
  await expect(activitySubmit.run(f.ctx, { ...input, threadId: "other-thread" })).rejects.toThrow();
});

test("Activity shows the final answer and all Planner changes for the session", async () => {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(f.ctx, {
    agentId: f.agent.id,
    key: "show-answer",
    prompt: "Update the ticket",
  });
  const receipt = f.receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["commentary", "answer"];
  f.ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "answer", role: "assistant", excerpt: "The ticket is active.", truncated: false }],
    nextCursor: null,
    coverage: "complete",
    unavailable: [],
    scannedBytes: 20,
  });
  const event = {
    projectId: f.ctx.projectId,
    resourceType: "session",
    resourceId: receipt.sessionId,
    sourceExtensionId: "planner",
    eventType: "extension.command",
    actorType: "system" as const,
    actorId: null,
    source: "api" as const,
    createdAt: "2026-12-13T10:00:00Z",
  };
  f.ctx.sessions.listActivity = async () => ({
    items: [
      {
        ...event,
        id: "other",
        summary: "Moved another issue",
        payloadJson: { metadata: { kind: "planner.ticket-change", requestId: "other" } },
      },
      {
        ...event,
        id: "actual",
        summary: "Moved PS-148 from Todo to Active",
        payloadJson: { metadata: { kind: "planner.ticket-change", requestId: receipt.requestId } },
      },
    ],
    nextCursor: null,
  });
  const { items } = await activityList.run(f.ctx, { agentId: f.agent.id });
  expect(items[0]).toMatchObject({
    answer: { text: "The ticket is active." },
    actions: [{ id: "other" }, { id: "actual", summary: "Moved PS-148 from Todo to Active" }],
  });
});

test("Activity shows each turn's final reply when the host has no saved-history reader", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const first = await activitySubmit.run(ctx, { agentId: agent.id, key: "first", prompt: "Start" });
  const initial = receipts.get(first.admissionKey!)!;
  initial.status = "completed";
  initial.assistantMessageIds = ["progress", "answer", "reasoning"];
  const next = await activitySubmit.run(ctx, {
    agentId: agent.id,
    key: "next",
    prompt: "Continue",
    threadId: first.id,
  });
  const followUp = receipts.get(next.admissionKey!)!;
  followUp.status = "completed";
  followUp.assistantMessageIds = ["follow-up"];

  ctx.sessions.history = undefined as never;
  const session = (await ctx.sessions.get(initial.sessionId))!;
  let reads = 0;
  ctx.sessions.getConversation = async () => {
    reads++;
    return {
      session,
      messages: [
        { id: "progress", role: "assistant", parts: [{ type: "text", text: "Working" }] },
        {
          id: "answer",
          role: "assistant",
          createdAt: 123,
          parts: [
            { type: "text", text: "Working".repeat(900) },
            { type: "tool", tool: "sample" },
            { type: "reasoning", text: "Private" },
            { type: "text", text: "First result" },
          ],
        },
        { id: "reasoning", role: "assistant", parts: [{ type: "reasoning", text: "Private" }] },
        { id: "follow-up", role: "assistant", parts: [{ type: "text", text: "Second result" }] },
        { id: "other", role: "assistant", parts: [{ type: "text", text: "Unrelated reply" }] },
      ],
    };
  };
  const { items } = await activityList.run(ctx, { agentId: agent.id });
  expect(items.find((item) => item.id === first.id)?.answer).toMatchObject({
    text: "First result",
    createdAt: 123,
    truncated: false,
  });
  expect(items.find((item) => item.id === next.id)?.answer?.text).toBe("Second result");
  expect(reads).toBe(1);
});

test.each([true, false])("Activity skips pre-tool text in saved history (truncated %s)", async (truncated) => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "truncated", prompt: "Check" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["reply"];
  const progress = truncated ? "a".repeat(4096) : "Working";
  const excerpt = truncated ? progress : `${progress}\nDone`;
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "reply", role: "assistant", excerpt, truncated }],
    coverage: "complete",
    unavailable: [],
    nextCursor: null,
    scannedBytes: 5000,
  });
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      {
        id: "reply",
        role: "assistant",
        parts: [
          { type: "text", text: progress },
          { type: "tool", tool: "sample" },
          { type: "text", text: "Done" },
        ],
      },
    ],
  });
  const read = async () => (await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer;
  expect(await read()).toMatchObject({ text: "Done", truncated: false });
  ctx.sessions.getConversation = async () => {
    throw new Error("unavailable");
  };
  expect(await read()).toMatchObject({ text: excerpt, truncated });
  if (!truncated) {
    ctx.sessions.getConversation = () => new Promise(() => {});
    expect(await read()).toMatchObject({ text: excerpt, truncated });
  }
});

test.each([true, false])("Activity never reports pre-tool progress as a final answer (split %s)", async (split) => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "tools", prompt: "Check" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = split ? ["progress", "tool"] : ["progress"];
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  const progress = { type: "text" as const, text: "Working" };
  const tool = { type: "tool" as const, tool: "sample" };
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "progress", role: "assistant", excerpt: "Working", truncated: false }],
    coverage: "complete",
    unavailable: [],
    nextCursor: null,
    scannedBytes: 120,
  });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: split
      ? [
          { id: "progress", role: "assistant", parts: [progress] },
          { id: "tool", role: "assistant", parts: [tool] },
        ]
      : [{ id: "progress", role: "assistant", parts: [progress, tool] }],
  });
  const { items } = await activityList.run(ctx, { agentId: agent.id });
  expect(items[0]?.answer).toBeNull();
});

test("Activity keeps a bounded final reply when saved history omits an oversized message", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "large", prompt: "Report" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["answer"];
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [],
    coverage: "partial",
    unavailable: [{ sessionId, code: "oversized_message" }],
    nextCursor: null,
    scannedBytes: 70_000,
  });
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  const prefix = "a".repeat(4095);
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [{ id: "answer", role: "assistant", parts: [{ type: "text", text: prefix + "😀".repeat(17_000) }] }],
  });
  const { items } = await activityList.run(ctx, { agentId: agent.id });
  expect(items[0]?.answer).toMatchObject({ text: prefix, truncated: true });
});

test("a removed thread cannot reserve the next Supervisor request", async () => {
  const f = await routineFixture();
  const first = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "removed-thread", prompt: "Start" });
  f.receipts.get(first.admissionKey!)!.status = "completed";
  f.ctx.sessions.get = async () => null;
  await expect(
    activitySubmit.run(f.ctx, {
      agentId: f.agent.id,
      key: "reply-removed-thread",
      prompt: "Continue",
      threadId: first.id,
    }),
  ).rejects.toThrow("This conversation is unavailable");
  const fresh = await activitySubmit.run(f.ctx, { agentId: f.agent.id, key: "new-thread", prompt: "Start again" });
  expect(fresh.sessionId).not.toBe(first.sessionId);
});

test("changing a memory category preserves its text and source", async () => {
  const { ctx, agent } = await routineFixture();
  const provenance = [
    { kind: "verified-fact" as const, sessionId: "session", requestId: "request", messageId: "message" },
  ];
  const first = await applyMemory(ctx.storage, agent.id, agent.memoryRevision, [
    {
      kind: "add",
      entryId: "fact",
      content: "Use Riverstone",
      provenance,
    },
  ]);
  const general = await applyMemory(ctx.storage, agent.id, first.revision, [
    { kind: "categorize", entryId: "fact", category: "general" },
  ]);
  expect(general.entries).toEqual([{ ...first.entries[0], category: "general" }]);
  const categorized = await applyMemory(ctx.storage, agent.id, general.revision, [
    {
      kind: "categorize",
      entryId: "fact",
      category: "project",
    },
  ]);
  expect(categorized.entries).toEqual([{ ...first.entries[0], category: "project", editedAt: categorized.createdAt }]);
  const unchanged = await applyMemory(ctx.storage, agent.id, categorized.revision, [
    { kind: "categorize", entryId: "fact", category: "project" },
  ]);
  expect(unchanged.entries).toEqual(categorized.entries);
});

test("Activity consults saved history when the conversation snapshot predates the final message", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "stale", prompt: "Check" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["progress", "answer"];
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [{ id: "progress", role: "assistant", parts: [{ type: "text", text: "Working" }] }],
  });
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "answer", role: "assistant", excerpt: "All done", truncated: false }],
    nextCursor: null,
    coverage: "complete",
    unavailable: [],
    scannedBytes: 120,
  });
  const { items } = await activityList.run(ctx, { agentId: agent.id });
  expect(items[0]?.answer?.text).toBe("All done");
});

test.each([
  true,
  false,
])("routine Activity retains the opening with or without a final reply (%s)", async (hasFinal) => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex, routineIndex]);
  const routine = await createRoutine(ctx, {
    agentId: agent.id,
    time: "09:00",
    timezone: "UTC",
    prompt: "Check work",
    name: "Automation",
  });
  await dispatchOccurrence(ctx, routine.id, "2026-12-11T09:00:00.000Z", { manual: true });
  const [receipt] = receipts.values();
  receipt!.exitCause = "completed";
  const session = (await ctx.sessions.get(receipt!.sessionId))!;
  const text = JSON.stringify({ activity: "I checked", channel: "not a command" });
  receipt!.status = "running";
  receipt!.assistantMessageIds = ["plan"];
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      { role: "assistant", id: "plan", parts: [{ type: "text", text: "Checking…" }] },
      {
        role: "assistant",
        id: "answer",
        parts: hasFinal ? [{ type: "text", text }] : [{ type: "tool", tool: "shell" }],
      },
    ],
  });
  const read = async () => (await activityList.run(ctx, { agentId: agent.id })).items[0];
  expect(await read()).toMatchObject({ opening: { text: "Checking…" }, answer: null });
  receipt!.status = "completed";
  receipt!.assistantMessageIds.push("answer");
  expect((await reconcileRoutine(ctx, routine.id, true)).active).toBe(false);
  ctx.sessions.getConversation = async () => ({ session, messages: [] });
  ctx.sessions.listActivity = async (id) => plannerActivity(id);
  expect(await read()).toMatchObject({
    actions: [{ id: "change" }],
    isAutomated: true,
    markdown: "",
    opening: { text: "Checking…" },
    answer: hasFinal ? { text } : null,
  });
});

test("rapid Activity replies queue in order while other threads start beside them", async () => {
  const { ctx, agent, inputs, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const start = (key: string) => activitySubmit.run(ctx, { agentId: agent.id, key, prompt: key });
  const other = await start("older");
  receipts.get(other.admissionKey!)!.status = "completed";
  const first = await start("start");
  const submit = ctx.sessions.submissions.submit;
  // Model the host's per-session FIFO behind the running root.
  const queue = [receipts.get(first.admissionKey!)!];
  ctx.sessions.submissions.submit = async (input) => {
    const receipt = await submit(input);
    if (input.target.kind === "existing" && input.target.sessionId === first.sessionId && !queue.includes(receipt)) {
      if (queue.length) receipt.status = "queued";
      queue.push(receipt);
    }
    return receipt;
  };
  const reply = (key: string, threadId = first.id) =>
    activitySubmit.run(ctx, { agentId: agent.id, key, prompt: key, threadId });
  const [second, third] = await Promise.all([reply("second"), reply("third")]);
  expect(inputs.slice(2).map(({ prompt, target }) => [prompt, target])).toEqual(
    ["second", "third"].map((prompt) => [planOpening + prompt, { kind: "existing", sessionId: first.sessionId! }]),
  );
  expect(second.requestId).not.toBe(third.requestId);
  expect((await reply("second")).requestId).toBe(second.requestId);
  const read = async () =>
    (await activityList.run(ctx, { agentId: agent.id, threadId: first.id })).items
      .reverse()
      .map(({ markdown, status }) => [markdown, status]);
  expect(await read()).toEqual([
    ["start", "running"],
    ["second", "queued"],
    ["third", "queued"],
  ]);
  expect(await reply("switch", other.id)).toMatchObject({ status: "submitted", sessionId: other.sessionId });
  const fresh = await start("new");
  expect(fresh.sessionId).not.toBe(first.sessionId);
  for (const turn of [first, second, third]) {
    const running = queue.shift()!;
    expect(running).toMatchObject({ key: turn.admissionKey, status: "running" });
    running.status = "completed";
    if (queue[0]) queue[0].status = "running";
    expect((await read()).map(([, status]) => status)).toEqual([
      ...Array(3 - queue.length).fill("completed"),
      ...queue.map((item) => item.status),
    ]);
  }
  expect(await read()).toEqual([
    ["start", "completed"],
    ["second", "completed"],
    ["third", "completed"],
  ]);
  expect((await start("new")).requestId).toBe(fresh.requestId);
});

test("cancelling the last reply keeps earlier work protected and retrying an upload reuses its receipt", async () => {
  const { ctx, agent, inputs, receipts, loseResponse } = await routineFixture();
  const agentId = agent.id;
  const first = await activitySubmit.run(ctx, { agentId, key: "first", prompt: "Start" });
  const reply = {
    agentId,
    threadId: first.id,
    prompt: "Review this",
    key: "file",
    attachments: [{ fileId: "file-id", name: "notes.txt" }],
  };
  loseResponse();
  expect((await activitySubmit.run(ctx, reply)).status).toBe("uncertain");
  const saved = await activitySubmit.run(ctx, reply);
  expect(saved.requestId).toBe("r2");
  expect(inputs).toHaveLength(2);
  expect(inputs[1].attachments).toEqual([{ file_id: "file-id" }]);
  receipts.get(saved.admissionKey!)!.status = "cancelled";
  // A new thread starts beside the running root and stays linked to it.
  const next = { agentId, key: "other", prompt: "New thread" };
  expect(await activitySubmit.run(ctx, next)).toMatchObject({ requestId: "r3", previousRunId: first.id });
});

test("Activity can recover an unconfirmed reply after reopening the thread", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  const root = await activitySubmit.run(ctx, { agentId, key: "start", prompt: "Start" });
  const submit = ctx.sessions.submissions.submit;
  ctx.sessions.submissions.submit = async () => {
    throw new Error("offline");
  };
  const reply = await activitySubmit.run(ctx, { agentId, threadId: root.id, key: "next", prompt: "Continue" });
  const list = await activityList.run(ctx, { agentId, threadId: root.id });
  expect(list.items.find((item) => item.id === reply.id)).toMatchObject({ needsResolution: true, canOpen: true });
  ctx.sessions.submissions.submit = submit;
  await expect(activitySubmit.run(ctx, { agentId, threadId: root.id, key: "later", prompt: "Later" })).rejects.toThrow(
    "unconfirmed",
  );
  expect(await retrySavedRun(ctx, reply.id, "manual")).toMatchObject({ sessionId: root.sessionId, requestId: "r2" });
});

test("replies wait for a visible root's admission, other threads start beside it, and stopping a queued reply leaves the root running", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  const submit = ctx.sessions.submissions.submit;
  const visible = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  ctx.sessions.submissions.submit = async (input) => {
    const receipt = await submit(input);
    if (input.target.kind === "new") {
      visible.resolve();
      await release.promise;
    } else receipt.status = "queued";
    return receipt;
  };
  const root = activitySubmit.run(ctx, { agentId, key: "start", prompt: "Start" });
  await visible.promise;
  const [turn] = (await activityList.run(ctx, { agentId })).items;
  const reply = activitySubmit.run(ctx, { agentId, threadId: turn.id, key: "next", prompt: "Continue" });
  const unrelated = activitySubmit.run(ctx, { agentId, key: "unrelated", prompt: "other" });
  const outcome = Promise.all([root, reply, unrelated]);
  release.resolve();
  const [first, next, other] = await outcome;
  expect(next.sessionId).toBe(first.sessionId);
  expect(other).toMatchObject({ status: "submitted" });
  expect(other.sessionId).not.toBe(first.sessionId);
  let stopped = false;
  ctx.sessions.stop = async () => {
    stopped = true;
    return undefined as never;
  };
  await expect(runsStop.run(ctx, { runId: next.id })).rejects.toThrow("queued");
  expect(stopped).toBe(false);
});

test("competing reply intents revalidate the winning session and both reach the queue", async () => {
  const { ctx, agent, inputs } = await routineFixture();
  const first = await wakeAgent(ctx, { agentId: agent.id, key: "root", prompt: "start" });
  const reply = (key: string) => wakeAgent(ctx, { agentId: agent.id, key, prompt: key, threadId: first.id });
  const results = await Promise.all([reply("a"), reply("b")]);
  expect(results.map((r) => r.sessionId)).toEqual([first.sessionId, first.sessionId]);
  expect(new Set(inputs.map((i) => i.key)).size).toBe(3);
});

test("a competing worker can wait for an intent published before its admission starts", async () => {
  const { ctx, agent, inputs } = await routineFixture();
  const first = await wakeAgent(ctx, { agentId: agent.id, key: "root", prompt: "start" });
  const visible = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const other = {
    ...ctx,
    events: {
      ...ctx.events,
      emit: async () => {
        visible.resolve();
        await release.promise;
        return undefined as never;
      },
    },
  };
  const input = { agentId: agent.id, prompt: "follow", threadId: first.id };
  const pending = wakeAgent(other, { ...input, key: "second" });
  await visible.promise;
  const next = wakeAgent(ctx, { ...input, key: "third" });
  const timer = setTimeout(() => release.resolve(), 1600);
  try {
    await Promise.all([pending, next]);
    expect(inputs.map((i) => i.key)).toEqual([
      first.admissionKey!,
      (await pending).admissionKey!,
      (await next).admissionKey!,
    ]);
  } finally {
    clearTimeout(timer);
    release.resolve();
  }
});

test("interrupting a saved reply leaves recovery available without replaying it on the next send", async () => {
  const { ctx, agent, inputs } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  const root = await activitySubmit.run(ctx, { agentId, key: "start", prompt: "Start" });
  const threadId = root.id;
  const controller = new AbortController();
  const interrupted = {
    ...ctx,
    signal: controller.signal,
    events: {
      ...ctx.events,
      emit: async () => {
        controller.abort(new Error("Interrupted"));
        return undefined as never;
      },
    },
  };
  await expect(
    activitySubmit.run(interrupted, { agentId, threadId, key: "interrupted", prompt: "First reply" }),
  ).rejects.toThrow("Interrupted");
  const later = { ...ctx, signal: AbortSignal.timeout(1000) };
  await expect(activitySubmit.run(later, { agentId, threadId, key: "later", prompt: "Next reply" })).rejects.toThrow(
    "unconfirmed",
  );
  expect(inputs.map((i) => i.prompt)).toEqual(["Start"].map((text) => planOpening + text));
  const { items } = await activityList.run(ctx, { agentId, threadId });
  const reply = items.find((item) => item.needsResolution)!;
  expect(await retrySavedRun(ctx, reply.id, "manual")).toMatchObject({ sessionId: root.sessionId, requestId: "r2" });
  expect(inputs.map((i) => i.prompt)).toEqual(["Start", "First reply"].map((text) => planOpening + text));
});

test("Activity shares a long checkpoint across turns and refreshes until the session changes", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const first = await activitySubmit.run(ctx, { agentId: agent.id, key: "start", prompt: "Start" });
  const a = receipts.get(first.admissionKey!)!;
  a.status = "completed";
  a.assistantMessageIds = ["first"];
  const second = await activitySubmit.run(ctx, { agentId: agent.id, key: "next", prompt: "Next", threadId: first.id });
  const b = receipts.get(second.admissionKey!)!;
  b.status = "completed";
  b.assistantMessageIds = ["second"];
  const session = (await ctx.sessions.get(a.sessionId))!;
  let version = "2026-12-16T10:00:00Z";
  ctx.sessions.get = async (id) => ({ ...session, id, updatedAt: version });
  let conversations = 0;
  ctx.sessions.getConversation = async () => {
    conversations++;
    throw new Error("offline");
  };
  let starts = 0;
  ctx.sessions.history.read = async ({ sessionId, cursor, messageId }) => {
    if (!cursor) starts++;
    const page = Number(cursor ?? 0);
    return {
      items:
        page < 7
          ? []
          : ["first", "second"]
              .filter((id) => !messageId || id === messageId)
              .map((id) => ({
                sessionId,
                messageId: id,
                role: "assistant" as const,
                excerpt: id + version,
                truncated: id === "second",
              })),
      nextCursor: page < 7 ? String(page + 1) : null,
      coverage: "complete",
      unavailable: [],
      scannedBytes: 192 * 1024,
    };
  };
  ctx.sessions.listActivity = async () => ({
    items: [a, b].map((receipt) => ({
      projectId: ctx.projectId,
      resourceType: "session",
      resourceId: receipt.sessionId,
      sourceExtensionId: "planner",
      eventType: "extension.command",
      actorType: "system" as const,
      actorId: null,
      source: "api" as const,
      createdAt: version,
      id: receipt.requestId,
      summary: receipt.requestId,
      payloadJson: { metadata: { kind: "planner.ticket-change", requestId: receipt.requestId } },
    })),
    nextCursor: null,
  });
  const read = async () => {
    const { items } = await activityList.run(ctx, { agentId: agent.id });
    for (const receipt of [a, b]) {
      const id = receipt.assistantMessageIds[0]!;
      expect(items.find((item) => item.id === (receipt === a ? first.id : second.id))).toMatchObject({
        answer: { text: id + version, truncated: receipt === b },
      });
    }
  };
  const fast = await activityList.run(ctx, { agentId: agent.id, deferAnswers: true });
  const scoped = await activityList.run(ctx, {
    agentId: agent.id,
    ids: [second.id],
    threadId: first.id,
    deferAnswers: true,
  });
  expect(scoped.items.map((item) => item.id)).toEqual([second.id]);
  expect(fast.items.flatMap((item) => item.actions.map((action) => action.id))).toEqual([a.requestId, b.requestId]);
  expect(fast.items.every((item) => item.answerPending)).toBe(true);
  expect([starts, conversations]).toEqual([0, 0]);
  const replies = await activityAnswers.run(ctx, { agentId: agent.id, ids: [first.id, second.id] });
  expect(replies.map((row) => row.answer?.text)).toEqual([`first${version}`, `second${version}`]);
  await read();
  await read();
  expect([starts, conversations]).toEqual([1, 1]);
  version = "2026-12-16T10:01:00Z";
  await read();
  expect([starts, conversations]).toEqual([2, 2]);
});

test("Activity retries provisional answers and invalidates structured answers on checkpoint edits", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "recovery", prompt: "check" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["reply"];
  const session = {
    ...(await ctx.sessions.get(receipt.sessionId))!,
    id: receipt.sessionId,
    updatedAt: "2026-12-16T12:00:00Z",
    changePositions: { reply: { id: "reply", position: 1, textDigest: "a".repeat(64) } },
  };
  ctx.sessions.get = async () => session;
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [{ sessionId, messageId: "reply", role: "assistant", excerpt: "Progress", truncated: true }],
    coverage: "complete",
    unavailable: [],
    scannedBytes: 4096,
    nextCursor: null,
  });
  ctx.sessions.getConversation = async () => {
    throw new Error("offline");
  };
  const read = async () => (await activityList.run(ctx, { agentId: agent.id })).items[0].answer?.text;
  expect(await read()).toBe("Progress");
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let reads = 0;
  ctx.sessions.getConversation = async () => {
    reads++;
    started.resolve();
    await gate.promise;
    return {
      session,
      messages: [
        {
          id: "reply",
          role: "assistant",
          parts: [
            { type: "text", text: "x".repeat(1400000) },
            { type: "tool", tool: "sample" },
            { type: "text", text: "Done" },
          ],
        },
      ],
    };
  };
  expect(await read()).toBe("Progress");
  expect(reads).toBe(0);
  setSystemTime(Date.now() + 61000);
  try {
    const pending = read();
    await Promise.race([pending, started.promise]);
    const concurrent = read();
    await Bun.sleep(20);
    gate.resolve();
    expect(await Promise.all([pending, concurrent])).toEqual(["Done", "Done"]);
  } finally {
    setSystemTime();
  }
  expect(await read()).toBe("Done");
  expect(reads).toBe(1);
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      {
        id: "reply",
        role: "assistant",
        parts: [
          { type: "text", text: "Done" },
          { type: "tool", tool: "sample" },
        ],
      },
    ],
  });
  session.updatedAt = "2026-12-16T12:01:00Z";
  expect(await read()).toBeUndefined();
  session.updatedAt = "2026-12-16T12:02:00Z";
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: "Edited" }] }],
  });
  session.changePositions.reply = { id: "another", position: 2, textDigest: "b".repeat(64) };
  expect(await read()).toBe("Edited");
});

test.each([true, false])("Activity isolates oversized history from the answer (same page %s)", async (samePage) => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const turn = await activitySubmit.run(ctx, { agentId: agent.id, key: "boundary", prompt: "check" });
  const receipt = receipts.get(turn.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["answer", "reasoning"];
  ctx.sessions.history.read = async ({ sessionId, cursor, limit }) => {
    const items = [
      { sessionId, messageId: "answer", role: "assistant" as const, excerpt: "Result", truncated: false },
      { sessionId, messageId: "next", role: "user" as const, excerpt: "Continue", truncated: false },
    ];
    const start = Number(cursor ?? 0);
    const end = start + (limit ?? 200);
    const extra = !samePage && start < 2 ? "2" : null;
    const omitted = samePage ? !start : start === 2;
    return {
      items: items.slice(start, end),
      nextCursor: end < 2 ? String(end) : extra,
      coverage: omitted ? "partial" : "complete",
      unavailable: omitted ? [{ sessionId, code: "oversized_message" }] : [],
      scannedBytes: 1024,
    };
  };
  expect((await activityList.run(ctx, { agentId: agent.id })).items[0].answer?.text).toBe("Result");
});

test("Activity keeps searching after partial progress for the final answer", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const run = await activitySubmit.run(ctx, { agentId: agent.id, key: "partial", prompt: "check" });
  const receipt = receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["progress", "answer"];
  ctx.sessions.history.read = async ({ sessionId, cursor }) => ({
    items: [
      {
        sessionId,
        messageId: cursor ? "answer" : "progress",
        role: "assistant",
        excerpt: cursor ? "Done" : "Working",
        truncated: false,
      },
    ],
    nextCursor: cursor ? null : "after",
    coverage: cursor ? "complete" : "partial",
    unavailable: [],
    scannedBytes: 1000,
  });
  expect((await activityList.run(ctx, { agentId: agent.id })).items[0].answer?.text).toBe("Done");
});

test("Activity shares a long conversation across batches and validates its checkpoint after metadata edits", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const ids: string[] = [];
  for (let index = 0; index < 13; index++) {
    const run = await activitySubmit.run(ctx, {
      agentId: agent.id,
      key: `batch-${index}`,
      prompt: "check",
      threadId: ids[0],
    });
    ids.push(run.id);
    const receipt = receipts.get(run.admissionKey!)!;
    receipt.status = "completed";
    receipt.assistantMessageIds = [run.id];
  }
  const session = { ...(await ctx.sessions.get("s1"))!, id: "s1", updatedAt: "2026-12-16T11:00:00Z" };
  ctx.sessions.get = async () => session;
  let reads = 0;
  let revision = "first";
  ctx.sessions.history.read = async ({ cursor }) => {
    if (cursor && cursor !== revision) throw Error("stale_history_cursor");
    return { items: [], coverage: "complete", nextCursor: revision, scannedBytes: 100, unavailable: [] };
  };
  const gate = Promise.withResolvers<void>();
  ctx.sessions.getConversation = async () => {
    reads++;
    await gate.promise;
    return {
      session,
      messages: [
        { id: "old", role: "user", parts: [{ type: "text", text: "x".repeat(1400000) }] },
        ...ids.map((id) => ({ id, role: "assistant" as const, parts: [{ type: "text" as const, text: revision }] })),
      ],
    };
  };
  const batch = (ids: string[]) => activityAnswers.run(ctx, { agentId: agent.id, ids });
  const pending = Promise.all([batch(ids.slice(0, 12)), batch(ids.slice(12))]);
  await Bun.sleep(30);
  gate.resolve();
  expect((await pending).flat().every((item) => item.answer?.text === "first")).toBe(true);
  expect(reads).toBe(1);
  session.updatedAt = "2026-12-16T11:01:00Z";
  expect((await batch([ids[0]]))[0].answer?.text).toBe("first");
  expect(reads).toBe(1);
  revision = "changed";
  session.updatedAt = "2026-12-16T11:02:00Z";
  expect((await batch([ids[0]]))[0].answer?.text).toBe("changed");
  expect(reads).toBe(2);
});

test("stopping a queued root cannot discard accepted replies", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  const first = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
  receipts.get(first.admissionKey!)!.status = "queued";
  ctx.sessions.get = async () => ({ status: "queued" }) as never;
  const second = await activitySubmit.run(ctx, { agentId, threadId: first.id, key: "second", prompt: "Second" });
  receipts.get(second.admissionKey!)!.status = "queued";
  ctx.sessions.stop = async () => {
    for (const receipt of receipts.values()) receipt.status = "cancelled";
    return undefined as never;
  };
  await expect(runsStop.run(ctx, { runId: first.id })).rejects.toThrow("queued");
  expect([...receipts.values()].map(({ status }) => status)).toEqual(["queued", "queued"]);
});

test("cancelled replies stay in submission order when the clock is tied", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  setSystemTime(new Date("2026-12-16T12:00:00Z"));
  try {
    const first = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
    const threadId = first.id;
    for (const key of ["A", "B", "C", "D", "E"]) {
      const turn = await activitySubmit.run(ctx, { agentId, threadId, key, prompt: key });
      receipts.get(turn.admissionKey!)!.status = "cancelled";
    }
    const page = await activityList.run(ctx, { agentId, threadId, deferAnswers: true });
    expect(page.items.reverse().map((item) => item.markdown)).toEqual(["Root", "A", "B", "C", "D", "E"]);
  } finally {
    setSystemTime();
  }
});

test("a cancelled middle reply cannot hide a queued root from the stop guard", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  const first = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
  const threadId = first.id;
  const submit = async (key: string) => activitySubmit.run(ctx, { agentId, threadId, key, prompt: key });
  receipts.get(first.admissionKey!)!.status = "queued";
  const second = await submit("second");
  receipts.get(second.admissionKey!)!.status = "queued";
  const third = await submit("third");
  receipts.get(second.admissionKey!)!.status = "cancelled";
  receipts.get(third.admissionKey!)!.status = "queued";
  ctx.sessions.get = async () => ({ status: "queued" }) as never;
  ctx.sessions.stop = async () => {
    for (const r of receipts.values()) r.status = "cancelled";
    return undefined as never;
  };
  await expect(runsStop.run(ctx, { runId: third.id })).rejects.toThrow("queued");
  expect(receipts.get(first.admissionKey!)!.status).toBe("queued");
});

test("stopping a queued request cannot cancel work submitted outside Supervisor", async () => {
  const { ctx, agent, receipts, inputs } = await routineFixture();
  const first = await activitySubmit.run(ctx, { agentId: agent.id, key: "root", prompt: "Root" });
  receipts.get(first.admissionKey!)!.status = "queued";
  const external = await ctx.sessions.submissions.submit({
    ...inputs[0],
    key: "external",
    target: { kind: "existing", sessionId: first.sessionId! },
  });
  external.status = "queued";
  ctx.sessions.get = async () => ({ status: "queued" }) as never;
  ctx.sessions.stop = async () => {
    for (const receipt of receipts.values()) receipt.status = "cancelled";
    return undefined as never;
  };
  await expect(runsStop.run(ctx, { runId: first.id })).rejects.toThrow("queued");
  expect(external.status).toBe("queued");
});

test("a refused reply leaves the queued root intact and directs stops to Sessions", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  const first = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
  receipts.get(first.admissionKey!)!.status = "queued";
  ctx.sessions.submissions.submit = async () => {
    throw Object.assign(new Error("Unavailable"), { name: "SessionCreateRefused" });
  };
  const reply = await activitySubmit.run(ctx, { agentId, threadId: first.id, key: "second", prompt: "Second" });
  expect(reply.status).toBe("refused");
  await expect(runsStop.run(ctx, { runId: first.id })).rejects.toThrow("Sessions");
  expect(receipts.get(first.admissionKey!)!.status).toBe("queued");
});

test("a failed Activity notification preserves an accepted reply", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  const first = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
  ctx.events.emit = async () => {
    throw new Error("offline");
  };
  const reply = await activitySubmit.run(ctx, { agentId, threadId: first.id, key: "second", prompt: "Second" });
  expect(reply.requestId).toBe(receipts.get(reply.admissionKey!)!.requestId);
  expect(receipts.size).toBe(2);
});

test("Activity posts and Slack mirrors stay on the calling request and retry once", async () => {
  const { activityPost, postingRun, mirrorPost } = await import("./activity-post");
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const run = await activitySubmit.run(ctx, { agentId: agent.id, key: "post-run", prompt: "check" });
  const { sessionId, requestId, deviceId, projectId } = receipts.get(run.admissionKey!)!;
  const subject = { kind: "session-request" as const, sessionId, requestId, deviceId };
  const task = {
    ...ctx,
    invocation: { ...ctx.invocation, authority: { version: 1 as const, projectId, deviceId, subject } },
  };
  expect(await postingRun.run(task, {})).toMatchObject({ agentId: agent.id, runId: run.id });
  await expect(activityPost.run(ctx, { message: "no" })).rejects.toThrow();
  const input = { message: "Checking", key: "check" };
  let refreshed = false;
  const emit = ctx.events.emit;
  task.events.emit = async () => {
    throw new Error("offline");
  };
  await expect(activityPost.run(task, input)).rejects.toThrow("offline");
  task.events.emit = async (...args) => {
    refreshed = true;
    return emit(...args);
  };
  await activityPost.run(task, input);
  expect(refreshed).toBe(true);
  task.events.emit = emit;
  await expect(activityPost.run(task, { ...input, message: "different" })).rejects.toThrow();
  const event = {
    agentId: agent.id,
    sessionId,
    requestId,
    deviceId,
    postId: "post-1",
    channelName: "#eng",
    text: "Ready?",
    createdAt: Date.now() + 1,
  };
  await mirrorPost.run({ ...ctx, eventId: "posted", deliveryId: "delivery" }, event);
  await mirrorPost.run({ ...ctx, eventId: "posted", deliveryId: "delivery" }, event);
  await mirrorPost.run(
    { ...ctx, eventId: "posted", deliveryId: "earlier" },
    { ...event, createdAt: 1, postId: "post-0", text: "Earlier" },
  );
  const page = await activityList.run(ctx, { agentId: agent.id });
  expect(page.items[0]?.posts).toMatchObject([
    { text: "Earlier" },
    { text: "Checking", sentTo: { kind: "activity" } },
    { text: "Ready?", sentTo: { kind: "slack", channel: "#eng" } },
  ]);
});

test.each(["reasoning", "step-finish"] as const)("Activity separates opening from the final after %s", async (type) => {
  const { finalAnswer } = await import("./activity-details");
  const boundary = type === "reasoning" ? { type, text: "private" } : { type };
  const answer = finalAnswer([
    { role: "assistant", id: "a", parts: [{ type: "text", text: "Plan." }, boundary, { type: "text", text: "Done." }] },
  ]);
  expect(answer).toMatchObject({ opening: { text: "Plan." }, text: "Done." });
});

test.each([
  true,
  false,
])("a tool-ending Activity turn keeps the plan without inventing a final reply (standalone %s)", async (standalone) => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const run = await activitySubmit.run(ctx, { agentId: agent.id, key: "plan", prompt: "check" });
  const receipt = receipts.get(run.admissionKey!)!;
  receipt.status = "completed";
  receipt.exitCause = "completed";
  receipt.assistantMessageIds = ["plan"];
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      {
        role: "assistant",
        id: "plan",
        parts: [{ type: "text", text: "Plan." }, ...(standalone ? [] : [{ type: "tool" as const, tool: "shell" }])],
      },
      ...(standalone ? [{ role: "tool" as const, id: "tool", parts: [] }] : []),
    ],
  });
  expect((await activityList.run(ctx, { agentId: agent.id })).items[0]).toMatchObject({
    opening: { text: "Plan." },
    answer: null,
  });
});

test("an older reply cannot overtake a newer turn behind another conversation", async () => {
  const { ctx, agent } = await routineFixture();
  const agentId = agent.id;
  const root = await activitySubmit.run(ctx, { agentId, key: "root", prompt: "Root" });
  const older = await activitySubmit.run(ctx, { agentId, threadId: root.id, key: "older", prompt: "Older" });
  const newer = await activitySubmit.run(ctx, { agentId, threadId: root.id, key: "newer", prompt: "Newer" });
  const other = await activitySubmit.run(ctx, { agentId, key: "other", prompt: "Elsewhere" });
  expect(other.previousRunId).toBe(newer.id);
  const current = { ...agent, activeRunId: other.id };
  await expect(replyTarget(ctx, current, older, root.id)).rejects.toThrow("unavailable");
  expect(await replyTarget(ctx, current, newer, root.id)).toMatchObject({ sessionId: root.sessionId });
});

test("Slack mirrors retry disabled linked sessions", async () => {
  const { mirrorPost, readPosts } = await import("./activity-post");
  const { agentKey, saveRecords } = await import("./storage");
  const { ctx, agent } = await routineFixture();
  const hook = { ...ctx, eventId: "posted", deliveryId: "delivery" };
  const event = {
    sessionId: "linked",
    requestId: "request",
    deviceId: agent.deviceId,
    postId: "slack",
    channelName: "#eng",
    text: "Hello",
    createdAt: 1,
  };
  ctx.sessions.query = async () => ({ items: [{ id: event.sessionId }], nextCursor: null }) as never;
  const recordId = ctx.storage.records.id(agentKey(agent.id));
  const read = () => readPosts(ctx, agent.id, event.sessionId, event.requestId);
  await saveRecords(ctx.storage, [{ recordId, set: { "/enabled": false } }]);
  await expect(mirrorPost.run(hook, event)).rejects.toThrow();
  expect(await read()).toBeUndefined();
  await saveRecords(ctx.storage, [{ recordId, set: { "/enabled": true } }]);
  await mirrorPost.run(hook, event);
  expect(await read()).toHaveLength(1);
});

test("late Slack mirrors cannot recreate Activity during or after deletion", async () => {
  const { mirrorPost, readPosts } = await import("./activity-post");
  const { agentKey, saveRecords } = await import("./storage");
  const { ctx, agent } = await routineFixture();
  const hook = { ...ctx, eventId: "posted", deliveryId: "delivery" };
  const event = {
    sessionId: "linked",
    requestId: "request",
    deviceId: agent.deviceId,
    channelName: "#eng",
    text: "Hello",
    createdAt: 1,
  };
  const recordId = ctx.storage.records.id(agentKey(agent.id));
  const read = () => readPosts(ctx, agent.id, event.sessionId, event.requestId);
  await saveRecords(ctx.storage, [{ recordId, set: { "/deleting": true } }]);
  await mirrorPost.run(hook, { ...event, agentId: agent.id, postId: "late" });
  await saveRecords(ctx.storage, [{ recordId, deleted: true }]);
  await mirrorPost.run(hook, { ...event, agentId: agent.id, postId: "missing" });
  expect(await read()).toBeUndefined();
});

test("a new Supervisor run snapshots a profile and an admission retry keeps the original model", async () => {
  const f = await routineFixture();
  const { configureAgent } = await import("./profiles");
  let model = "original";
  Object.assign(f.ctx.commands, {
    discover: async () => [{ extensionId: "pstdio.agent-profiles", command: { extensionId: "pstdio.agent-profiles" } }],
    execute: async () => ({
      ok: true,
      value: {
        status: "ready",
        profile: { name: "Helper" },
        harness: { harnessId: "code", model, instructions: `Use ${model}.` },
      },
    }),
  });
  await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: f.agent.configRevision,
    harness: { profileId: "helper" },
  });
  const request = { agentId: f.agent.id, key: "snapshot", prompt: "Check work" };
  expect(await wakeAgent(f.ctx, request)).toMatchObject({ harness: "code", model });
  expect(f.inputs[0]?.prompt).toBe(`${planOpening}Use original.\n\nCheck work`);
  model = "edited";
  expect(await wakeAgent(f.ctx, request)).toMatchObject({ harness: "code", model: "original" });
});
