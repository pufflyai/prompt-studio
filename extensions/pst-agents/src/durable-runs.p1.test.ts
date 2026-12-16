import { expect, test } from "bun:test";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { activityList, activityOpen, activitySubmit, routinesList } from "./agent-ui";
import { runsStop } from "./history-commands";
import { runIndex } from "./indexes";
import { applyMemory } from "./memory";
import { routineFixture } from "./routine.test-fixture";
import { show } from "./routine-commands";
import { routineIndex } from "./routine-indexes";
import { createRoutine, dispatchOccurrence, pauseRoutine, reconcileRoutine } from "./routines";
import { refreshRun, retrySavedRun, wakeAgent } from "./runs";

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
  expect(f.inputs[0]?.prompt).toBe(prompt);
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
  expect(opened).toMatchObject([{ kind: "page", resource: { id: "s1", type: "session" } }]);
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
  await expect(wakeAgent(f.ctx, { agentId: f.agent.id, key: "two", prompt: "More work" })).rejects.toThrow();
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
  await expect(wakeAgent(f.ctx, { ...request, key: "different" })).rejects.toThrow();
  release.resolve();
  const results = await Promise.all([first, second]);
  expect(submissions).toBe(1);
  expect(results.map((run) => run.status)).toEqual(["refused", "refused"]);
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
  expect(f.inputs[0]?.prompt).toBe("  Keep these words.  ");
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

test("Activity shows only the final answer and actions for that request", async () => {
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
  f.ctx.sessions.history.read = async ({ sessionId, messageId }) => ({
    items: [
      { sessionId, messageId: messageId!, role: "assistant", excerpt: "The ticket is active.", truncated: false },
    ],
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
    actions: [{ id: "actual", summary: "Moved PS-148 from Todo to Active" }],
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
  expect(items.find((item) => item.id === first.id)?.answer).toEqual({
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
  const categorized = await applyMemory(ctx.storage, agent.id, first.revision, [
    {
      kind: "categorize",
      entryId: "fact",
      category: "project",
    },
  ]);
  expect(categorized.entries).toEqual([
    { entryId: "fact", category: "project", content: "Use Riverstone", provenance },
  ]);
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

const checkDelivery = async (choice: string) => {
  const messages = {
    "already paused": "Needs approval.",
    paused: "Needs approval.",
    legacy: "Choose a time.",
    short: "Please choose a release window.",
    multibyte: "朝".repeat(1500),
    "pending link": "Should I prioritize the release?",
  };
  const channel = messages[choice as keyof typeof messages] ?? null;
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
  const sent: unknown[] = [];
  let pendingLink = choice === "pending link";
  let overloaded = choice === "multibyte";
  ctx.commands.execute = (async (_ref, { params }) => {
    if (pendingLink) {
      pendingLink = false;
      return { ok: true, status: "success", value: { queued: false, retry: true } };
    }
    if (overloaded) {
      overloaded = false;
      return { ok: false, status: "rejected", code: "extension_overloaded", reason: "Retry" };
    }
    sent.push(params);
    return { ok: true, status: "success", value: { queued: true } };
  }) as typeof ctx.commands.execute;
  const activity = channel ? "Which release window works?" : "All clear.";
  receipt!.status = "completed";
  receipt!.assistantMessageIds = ["answer"];
  const session = (await ctx.sessions.get(receipt!.sessionId))!;
  const worker = {
    ...ctx,
    invocation: {
      ...ctx.invocation,
      authority: {
        version: 1 as const,
        projectId: ctx.projectId,
        deviceId: "device",
        subject: {
          kind: "automation" as const,
          deviceId: "device",
          commandRef: "pstdio.agents.command.routines.dispatch-batch",
          runId: "run",
        },
      },
    },
  };
  ctx.sessions.getConversation = async () => ({ session, messages: [] });
  ctx.sessions.history.read = async ({ sessionId }) => ({
    items: [
      {
        sessionId,
        messageId: "answer",
        role: "assistant",
        excerpt: `Working...\n${JSON.stringify({ activity, channel })}`,
        truncated: false,
      },
    ],
    nextCursor: null,
    coverage: "complete",
    unavailable: [],
    scannedBytes: 120,
  });
  const stale = await activityList.run(ctx, { agentId: agent.id });
  expect(stale.items[0]?.answer).toBeNull();
  expect((await reconcileRoutine(worker, routine.id, true)).active).toBe(true);
  const busy = async () =>
    (await routinesList.run(ctx, { agentId: agent.id })).items.find((item) => item.id === routine.id)?.active;
  expect(await busy()).toBe(true);
  for (const custom of [
    '[{"activity":"Build passed","channel":"stable"}]',
    '{"activity":"Deploy","failed":2}',
    '{"failed":0}',
    'Build passed. Release metadata {"channel":"stable","build":42}',
    '{"channel":"stable","build":42}',
  ]) {
    ctx.sessions.getConversation = async () => ({
      session,
      messages: [{ id: "answer", role: "assistant", parts: [{ type: "text", text: custom }] }],
    });
    expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer?.text).toBe(custom);
  }
  for (const oversized of [
    { activity: "x".repeat(33000), channel: null },
    { channel: "x".repeat(33000), activity },
  ]) {
    ctx.sessions.getConversation = async () => ({
      session,
      messages: [{ id: "answer", role: "assistant", parts: [{ type: "text", text: JSON.stringify(oversized) }] }],
    });
    expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer).toBeNull();
  }
  for (const invalid of ["", "a".repeat(3001), 42]) {
    const text = JSON.stringify({ source: "routine", activity, channel: invalid });
    ctx.sessions.getConversation = async () => ({
      session,
      messages: [{ id: "answer", role: "assistant", parts: [{ type: "text", text }] }],
    });
    expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer?.text).toBe(activity);
  }
  expect(await show.run(ctx, { routineId: routine.id })).toMatchObject({
    agentEnabled: true,
    revision: routine.revision,
  });
  const report = JSON.stringify({ activity, channel });
  const chunks = choice === "multibyte" ? [report.slice(0, 15), report.slice(15, -5), report.slice(-5)] : [report];
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [{ id: "answer", role: "assistant", parts: chunks.map((text) => ({ type: "text" as const, text })) }],
  });
  if (choice === "short") {
    const read = ctx.sessions.getConversation;
    ctx.sessions.getConversation = async (id) => {
      await Bun.sleep(1650);
      return read(id);
    };
  }
  const { items } = await activityList.run(ctx, { agentId: agent.id });
  expect(items[0]).toMatchObject({
    isAutomated: true,
    markdown: "",
    actor: { name: agent.name },
    answer: { text: activity },
    canReply: true,
  });
  if (choice !== "short") {
    if (channel) expect((await reconcileRoutine(ctx, routine.id, true)).active).toBe(true);
    for (let i = 0; i < 5; i++) await reconcileRoutine(ctx, routine.id);
    expect(await busy()).toBe(Boolean(channel));
  }
  expect(sent).toHaveLength(0);
  if (choice === "legacy") {
    const legacy = {
      ...ctx,
      source: "automation" as const,
      invocation: { ...ctx.invocation, source: "automation" as const, authority: undefined },
    };
    expect((await reconcileRoutine(legacy, routine.id, true)).active).toBe(false);
    expect(sent).toHaveLength(0);
    expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer?.text).toBe(activity);
    return;
  }
  if (choice === "already paused") await pauseRoutine(ctx, routine.id, routine.revision, false);
  if (choice === "paused") {
    const read = ctx.sessions.getConversation;
    ctx.sessions.getConversation = async (id) => {
      await pauseRoutine(ctx, routine.id, routine.revision, false);
      return read(id);
    };
  }
  await reconcileRoutine(worker, routine.id, true);
  if (choice === "multibyte") {
    const read = ctx.sessions.getConversation;
    ctx.sessions.getConversation = async () => ({ session, messages: [] });
    expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer?.text).toBe(activity);
    ctx.sessions.getConversation = read;
  }
  expect((await reconcileRoutine(worker, routine.id, true)).active).toBe(false);
  expect(await busy()).toBe(false);
  ctx.sessions.getConversation = async () => ({ session, messages: [] });
  const settled = await activityList.run(ctx, { agentId: agent.id });
  expect(settled.items[0]?.answer?.text).toBe(activity);
  if (channel) expect(JSON.stringify(settled.items)).not.toContain(channel);
  ctx.sessions.submissions.get = async () => {
    throw new Error("temporarily unavailable");
  };
  expect((await activityList.run(ctx, { agentId: agent.id })).items[0]?.answer?.text).toBe(activity);
  expect(sent).toEqual(
    channel && !choice.endsWith("paused")
      ? [expect.objectContaining({ message: channel, routineId: routine.id, routineRevision: routine.revision })]
      : [],
  );
};

// The short case waits 1.65 s for each of two conversation reads before checking delivery.
test("Activity and delivery respect the model's short choice", () => checkDelivery("short"), 15_000);
test.each(["pending link", "multibyte", "quiet", "legacy", "paused", "already paused"])(
  "Activity and delivery respect the model's %s choice",
  checkDelivery,
);

test("rapid Activity replies queue in order and keep the agent busy until the thread drains", async () => {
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
    if (input.target.kind === "existing" && !queue.includes(receipt)) {
      if (queue.length) receipt.status = "queued";
      queue.push(receipt);
    }
    return receipt;
  };
  const reply = (key: string, threadId = first.id) =>
    activitySubmit.run(ctx, { agentId: agent.id, key, prompt: key, threadId });
  const [second, third] = await Promise.all([reply("second"), reply("third")]);
  expect(inputs.slice(2).map(({ prompt, target }) => [prompt, target])).toEqual(
    ["second", "third"].map((prompt) => [prompt, { kind: "existing", sessionId: first.sessionId! }]),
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
  await expect(reply("switch", other.id)).rejects.toThrow("active request");
  for (const turn of [first, second, third]) {
    await expect(start("new")).rejects.toThrow("active request");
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
  expect((await start("new")).requestId).toBeDefined();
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
  const next = { agentId, key: "other", prompt: "New thread" };
  await expect(activitySubmit.run(ctx, next)).rejects.toThrow("active request");
  receipts.get(first.admissionKey!)!.status = "completed";
  expect((await activitySubmit.run(ctx, next)).requestId).toBe("r3");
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

test("replies wait for a visible root's admission and stopping a queued reply leaves the root running", async () => {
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
  const outcome = Promise.all([root, reply]);
  await expect(activitySubmit.run(ctx, { agentId, key: "unrelated", prompt: "other" })).rejects.toThrow("starting");
  release.resolve();
  const [first, next] = await outcome;
  expect(next.sessionId).toBe(first.sessionId);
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

test("a reply queued only for capacity can be stopped", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const first = await wakeAgent(ctx, { agentId: agent.id, key: "root", prompt: "start" });
  receipts.get(first.admissionKey!)!.status = "completed";
  const reply = await wakeAgent(ctx, { agentId: agent.id, key: "reply", prompt: "reply", threadId: first.id });
  const receipt = receipts.get(reply.admissionKey!)!;
  receipt.status = "queued";
  ctx.sessions.get = async () => ({ status: "queued" }) as never;
  ctx.sessions.stop = async () => {
    receipt.status = "cancelled";
    return undefined as never;
  };
  expect((await runsStop.run(ctx, { runId: reply.id })).requestStatus).toBe("cancelled");
});

test("a reply can stop once the earlier turn finishes and only capacity is pending", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const first = await wakeAgent(ctx, { agentId: agent.id, key: "root", prompt: "start" });
  const reply = await wakeAgent(ctx, { agentId: agent.id, key: "reply", prompt: "reply", threadId: first.id });
  receipts.get(first.admissionKey!)!.status = "completed";
  const receipt = receipts.get(reply.admissionKey!)!;
  receipt.status = "queued";
  ctx.sessions.get = async () => ({ status: "queued" }) as never;
  ctx.sessions.stop = async () => {
    receipt.status = "cancelled";
    return undefined as never;
  };
  expect((await runsStop.run(ctx, { runId: reply.id })).requestStatus).toBe("cancelled");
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
  expect(inputs.map((i) => i.prompt)).toEqual(["Start"]);
  const { items } = await activityList.run(ctx, { agentId, threadId });
  const reply = items.find((item) => item.needsResolution)!;
  expect(await retrySavedRun(ctx, reply.id, "manual")).toMatchObject({ sessionId: root.sessionId, requestId: "r2" });
  expect(inputs.map((i) => i.prompt)).toEqual(["Start", "First reply"]);
});
