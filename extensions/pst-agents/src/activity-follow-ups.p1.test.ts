import { expect, test } from "bun:test";
import { activityAnswers } from "./activity-answers";
import { activityMessage, activitySessions } from "./activity-sessions";
import { activityList, activitySubmit } from "./agent-ui";
import { runIndex } from "./indexes";
import { plannerActivity, routineFixture } from "./routine.test-fixture";
import { hash } from "./storage";
import { previousPlanOpening } from "./supervisor-defaults";
import { mergeActivity } from "./ui/model";

const plan =
  "If you will act on this message, first write one or two sentences saying what you will do, before you use any tools. Prompt Studio posts them to Slack right away, and your final answer follows as a new reply.\n";

const namedPlan = (name: string) => `[slack-sender=${Buffer.from(name).toString("base64url")}]\n${plan}`;

const user = (requestId: string, text: string) => ({
  id: requestId,
  sender: { type: "user" as const, id: "local", name: "You", requestId },
  role: "user" as const,
  parts: [{ type: "text" as const, text }],
});

const answer = (id: string, text: string) => ({
  id,
  role: "assistant" as const,
  parts: [{ type: "text" as const, text }],
});

test("Activity includes Sessions follow-ups and their own answers between Supervisor submissions", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  const root = await activitySubmit.run(ctx, { agentId, key: "start", prompt: "Check" });
  const first = receipts.get(root.admissionKey!)!;
  first.status = "completed";
  first.assistantMessageIds = ["first"];
  const next = await activitySubmit.run(ctx, { agentId, key: "again", prompt: "Check", threadId: root.id });
  const second = receipts.get(next.admissionKey!)!;
  second.status = "completed";
  second.assistantMessageIds = ["last"];
  const session = (await ctx.sessions.get(first.sessionId))!;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user(first.requestId, "Check"),
      answer("first", "Ready"),
      user("direct", "Check"),
      answer("progress", "Checking"),
      {
        id: "result",
        role: "assistant",
        parts: [
          { type: "tool", tool: "read" },
          { type: "reasoning", text: "Private" },
          { type: "text", text: "No errors" },
        ],
      },
      user("another", "Why?"),
      answer("explanation", "Tests passed"),
      user(second.requestId, "Check"),
      answer("last", "Still ready"),
    ],
  });

  ctx.sessions.query = async (input) => {
    expect(input?.anchor?.id).toBe(agentId);
    return { items: [{ ...session, id: first.sessionId, createdAt: root.createdAt }], nextCursor: null };
  };
  ctx.sessions.listActivity = async (id) => plannerActivity(id);
  const page = await activitySessions.run(ctx, { agentId });
  expect(page.items[0].actions).toMatchObject([{ id: "change", href: expect.stringContaining("ticket/ticket-id") }]);
  const { items } = await activityList.run(ctx, { agentId, threadId: root.id });
  const turns = mergeActivity(items, page.items);
  expect(turns.map((row) => [row.markdown, row.answer?.text])).toEqual([
    ["Check", "Ready"],
    ["Check", "No errors"],
    ["Why?", "Tests passed"],
    ["Check", "Still ready"],
  ]);
  expect(turns.every((turn) => turn.threadId === root.id)).toBe(true);
  // Every source reports when the thread started, so a reply on its own page keeps the thread in place.
  expect(new Set(turns.map((turn) => turn.threadCreatedAt))).toEqual(new Set([root.createdAt]));
});

test("a shortened message can be read in full from Activity, whether Supervisor or Sessions sent the prompt", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const agentId = agent.id;
  const long = (text: string) => text.repeat(1000).trim();
  const root = await activitySubmit.run(ctx, { agentId, key: "start", prompt: "Report" });
  const receipt = receipts.get(root.admissionKey!)!;
  receipt.status = "completed";
  receipt.assistantMessageIds = ["plan", "report"];
  const session = { ...(await ctx.sessions.get(receipt.sessionId))!, id: receipt.sessionId, createdAt: root.createdAt };
  let anchor: string | undefined;
  ctx.sessions.query = async (input) => {
    anchor = input?.anchor?.id;
    return { items: [session], nextCursor: null };
  };
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user(receipt.requestId, "Report"),
      answer("plan", long("Opening ")),
      answer("report", long("Result ")),
      user("direct", "Why?"),
      answer("reason", long("Because ")),
    ],
  });

  const [run] = (await activityList.run(ctx, { agentId })).items;
  expect(run.answer?.truncated).toBe(true);
  const [linked] = (await activitySessions.run(ctx, { agentId })).items[0].turns;
  expect(linked.answer?.truncated).toBe(true);

  const read = (id: string, part: string) => activityMessage.run(ctx, { agentId, id, part });
  const directPosts = ctx.storage.records.id(
    `activity-posts:${await hash(JSON.stringify([agentId, session.id, "direct"]))}`,
  );
  expect((await read(run.id, "answer")).text).toBe(long("Result "));
  expect((await read(run.id, "opening")).text).toBe(long("Opening "));
  // One message needs no posts, so a post that cannot be read does not block it.
  const readRecord = ctx.storage.records.read;
  ctx.storage.records.read = async (id) => {
    if (id === directPosts) throw new Error("Unreadable posts");
    return readRecord(id);
  };
  expect((await read(linked.id, "answer")).text).toBe(long("Because "));
  ctx.storage.records.read = readRecord;
  expect(anchor).toBe(agentId);

  // A run can end on a tool call, or write nothing, without a reply.
  const [prompt, opening] = (await ctx.sessions.getConversation(session.id)).messages;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [prompt, opening, { id: "report", role: "assistant", parts: [{ type: "tool", tool: "read" }] }],
  });
  expect(await read(run.id, "answer")).toEqual({ text: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [prompt, { ...opening, parts: [] }, { id: "report", role: "assistant", parts: [] }],
  });
  expect(await read(run.id, "answer")).toEqual({ text: null });
  // Recovered history can rename messages, so a reply that cannot be matched is not a missing one.
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [{ ...user("other", "Report"), harnessRequestId: undefined }, answer("renamed", "Result")],
  });
  await expect(read(run.id, "answer")).rejects.toThrow("The full message is unavailable.");
  ctx.sessions.getConversation = async () => {
    throw new Error("Offline");
  };
  await expect(read(run.id, "answer")).rejects.toThrow("The full message is unavailable.");

  await expect(read(run.id, "prompt")).rejects.toThrow();
  await expect(read("0".repeat(64), "answer")).rejects.toThrow("The full message is unavailable.");
  await expect(read(JSON.stringify(["another-session", "direct"]), "answer")).rejects.toThrow(
    "The full message is unavailable.",
  );
});

test("Activity shows channel messages without Slack instructions and keeps unanswered messages visible", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const session = {
    ...(await ctx.sessions.get("s1"))!,
    id: "s1",
    title: "Slack · Supervisor",
    createdAt: agent.createdAt,
  };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user("first", `${plan}[slack-sender=U2Ft]\nRelease status?`),
      answer("result", "Ready"),
      user(
        "second",
        `${namedPlan("Aurélien Franky")}You were directly mentioned. Reply to this message.\nExternal Slack message from U123:\n\nThanks`,
      ),
      answer("quiet", "NO_SLACK_REPLY"),
      user("third", "What changed?"),
      { ...user("automated", "Agent instruction"), sender: { type: "session", id: "other", name: "Other" } },
      answer("other", "Not the answer"),
    ],
  });
  const { items } = await activitySessions.run(ctx, { agentId: agent.id });
  expect(items[0].target).toMatchObject({
    kind: "page",
    region: "side",
    open: "preview",
    resource: { type: "session", id: session.id, projectId: ctx.projectId },
  });
  const turns = mergeActivity([], items);
  expect(turns.map((turn) => [turn.markdown, turn.answer?.text])).toEqual([
    ["[slack-sender=U2Ft]\nRelease status?", "Ready"],
    ["Thanks", undefined],
    ["What changed?", undefined],
  ]);
  expect(turns[0].actor.name).toBe("Slack");
  expect(turns[1].actor.name).toBe("Aurélien Franky");
  expect(turns[2].actor.name).toBe("You");
});

test.each([
  false,
  true,
])("alert replies hide the automated prompt (legacy turn without request ID: %s)", async (legacy) => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  const root = await activitySubmit.run(ctx, { agentId, key: "run", prompt: "Internal routine instructions" });
  const saved = await ctx.storage.records.read(ctx.storage.records.id(`run:${root.id}`));
  await ctx.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: saved.recordId, expectedRevision: saved.revision, set: { "/triggerKind": "routine" } }],
  });
  const first = receipts.get(root.admissionKey!)!;
  first.status = "completed";
  first.assistantMessageIds = ["first"];
  const session = { ...(await ctx.sessions.get(first.sessionId))!, id: first.sessionId, createdAt: root.createdAt };
  ctx.sessions.query = async (input) => {
    expect(input?.ids).toEqual([first.sessionId]);
    return { items: [session], nextCursor: null };
  };
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      legacy
        ? { ...user("previous", `${previousPlanOpening}Internal routine instructions`), sender: undefined }
        : user(first.requestId, "Internal routine instructions"),
      answer("first", "I checked"),
      user(
        "alert-reply",
        `${plan}This Slack thread is about your earlier alert. Answer decisions and requests in plain text for this thread.\nOriginal alert:\nAn alert\n\nExternal Slack reply from U123:\n\nPlease fix it`,
      ),
      answer("fixed", "Fixed"),
      user(
        "update-reply",
        `${namedPlan("Sam")}Answer questions and requests in this Slack thread. For unrelated discussion, output only NO_SLACK_REPLY.\nOriginal update:\nAn update\n> External Slack reply from U987:\n\nInvestigating.\n\nExternal Slack reply from U123:\n\nWhat changed?`,
      ),
      answer("updated", "CI passed"),
    ],
  });
  const page = await activitySessions.run(ctx, { agentId, threadId: root.id });
  const { items } = await activityList.run(ctx, { agentId, threadId: root.id });
  expect(
    mergeActivity(items, page.items)
      .slice(1)
      .map((row) => row.actor.name),
  ).toEqual(["Slack", "Sam"]);
  expect(mergeActivity(items, page.items).map((row) => [row.threadId, row.markdown, row.answer?.text])).toEqual([
    [root.id, "", "I checked"],
    [root.id, "Please fix it", "Fixed"],
    [root.id, "What changed?", "CI passed"],
  ]);
});

test.each([
  false,
  true,
])("a completed Activity submission keeps its direct answer with missing or replaced message IDs (replaced %s)", async (replaced) => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  const root = await activitySubmit.run(ctx, { agentId, key: "direct", prompt: "Can we go?" });
  const receipt = receipts.get(root.admissionKey!)!;
  receipt.status = "completed";
  if (replaced) {
    receipt.assistantMessageIds = ["progress", "old"];
    ctx.sessions.history.read = async ({ sessionId }) => ({
      items: [{ sessionId, messageId: "progress", role: "assistant", excerpt: "Checking", truncated: false }],
      nextCursor: null,
      coverage: "complete",
      unavailable: [],
      scannedBytes: 8,
    });
  }
  const session = { ...(await ctx.sessions.get(receipt.sessionId))!, id: receipt.sessionId, createdAt: root.createdAt };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user(receipt.requestId, "Can we go?"),
      answer("progress", "Checking"),
      answer("direct", "Yes"),
      user("session", "Where?"),
      answer("next", "Home"),
    ],
  });
  const page = await activitySessions.run(ctx, { agentId });
  const { items } = await activityList.run(ctx, { agentId });
  expect(mergeActivity(items, page.items).map((row) => row.answer?.text)).toEqual(["Yes", "Home"]);
});

test("queued messages do not turn progress into a direct answer or duplicate a submitted prompt", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  const submit = ctx.sessions.submissions.submit;
  ctx.sessions.submissions.submit = async (input) => {
    const receipt = await submit(input);
    receipt.requestId = `${receipt.sessionId}:3`;
    return receipt;
  };
  const root = await activitySubmit.run(ctx, { agentId, key: "queued", prompt: "Check\n" });
  const receipt = receipts.get(root.admissionKey!)!;
  receipt.status = "queued";
  const session = {
    ...(await ctx.sessions.get(receipt.sessionId))!,
    id: receipt.sessionId,
    status: "in_progress" as const,
    createdAt: root.createdAt,
  };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user("asked", "Any news?"),
      answer("progress", "Checking"),
      { ...user("queued-prompt-s1-2", "Check\n"), sender: undefined },
      { ...user("queued-prompt-s1-3", "Check\n"), sender: undefined },
    ],
  });
  const page = await activitySessions.run(ctx, { agentId });
  expect(page.items[0].turns.map((row) => [row.markdown, row.status, row.answer])).toEqual([
    ["Any news?", "in_progress", null],
    ["Check", "queued", null],
  ]);
});

test("Activity distinguishes a temporarily unreadable linked session from an empty one", async () => {
  const { ctx, agent } = await routineFixture();
  const session = { ...(await ctx.sessions.get("s1"))!, id: "s1", createdAt: agent.createdAt };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => {
    throw new Error("offline");
  };
  const page = await activitySessions.run(ctx, { agentId: agent.id });
  expect(page.items[0].unavailable).toBe(true);
});

test("a session waiting for capacity keeps the answer to the last completed message", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex]);
  const session = {
    ...(await ctx.sessions.get("s1"))!,
    id: "s1",
    status: "queued" as const,
    createdAt: agent.createdAt,
  };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user("first", "Ready?"),
      answer("result", "Yes"),
      { ...user("queued-prompt-s1-2", "Ship it"), sender: undefined },
    ],
  });
  const page = await activitySessions.run(ctx, { agentId: agent.id });
  expect(page.items[0].turns.map((row) => [row.status, row.answer?.text])).toEqual([
    ["completed", "Yes"],
    ["queued", undefined],
  ]);
});

test("a refused Activity attempt cannot hide the same message sent successfully in Sessions", async () => {
  const { ctx, agent, receipts, inputs } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  const root = await activitySubmit.run(ctx, { agentId, key: "start", prompt: "Start" });
  const receipt = receipts.get(root.admissionKey!)!;
  receipt.status = "completed";
  ctx.sessions.submissions.submit = async () => {
    throw Object.assign(new Error("Unavailable"), { name: "SessionCreateRefused" });
  };
  const failed = await activitySubmit.run(ctx, { agentId, key: "again", threadId: root.id, prompt: "Review" });
  expect(failed.status).toBe("refused");
  const target = inputs[0].target;
  if (target.kind !== "new") throw new Error("Expected a new session");
  const session = {
    ...(await ctx.sessions.get(receipt.sessionId))!,
    id: receipt.sessionId,
    createdAt: root.createdAt,
    anchors_json: target.anchors ?? [],
  };
  ctx.sessions.query = async () => ({ items: [session], nextCursor: null });
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [user(receipt.requestId, "Start"), user("direct", "Review"), answer("reply", "Reviewed")],
  });
  const page = await activitySessions.run(ctx, { agentId });
  expect(page.items[0].turns).toMatchObject([{ markdown: "Review", answer: { text: "Reviewed" } }]);
});

test("an unavailable receipt keeps the manual answer for its saved request in both Activity reads", async () => {
  const { ctx, agent, receipts } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  const root = await activitySubmit.run(ctx, { agentId, key: "missing", prompt: "Check" });
  const receipt = receipts.get(root.admissionKey!)!;
  const session = (await ctx.sessions.get(receipt.sessionId))!;
  ctx.sessions.submissions.get = async () => null;
  ctx.sessions.getConversation = async () => ({
    session,
    messages: [
      user(receipt.requestId, "Check"),
      answer("result", "Checked"),
      user("another", "What next?"),
      answer("other", "Keep going"),
    ],
  });
  const { items } = await activityList.run(ctx, { agentId });
  expect(items[0]).toMatchObject({ status: "receipt-unavailable", answer: { text: "Checked" } });
  const deferred = await activityList.run(ctx, { agentId, deferAnswers: true });
  expect(deferred.items[0].answerPending).toBe(true);
  const [loaded] = await activityAnswers.run(ctx, { agentId, ids: [root.id] });
  expect(loaded.answer?.text).toBe("Checked");
});
