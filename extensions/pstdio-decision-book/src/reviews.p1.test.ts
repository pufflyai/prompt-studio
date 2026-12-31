import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createMemoryStorage, makeCommandArgs } from "@pstdio/sdk/testing";
import { decisionCommands } from "./decision-commands";
import { capture } from "./decisions";
import { tabExample, tabProposal } from "./tabs.fixture";
import { reviewHistory } from "./history";
import { BOOK_PATH, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";
import { readBook } from "./read";
import { reviewCommands as commands } from "./review-commands";
import { type Review, reviewQueue, toAnswer, toQuestion } from "./reviews";

const review: Review = {
  id: "r",
  workspaceId: "w",
  decision: "D-001",
  context: "C",
  at: "2026-12-30T10:00:00.000Z",
};
const idea = (id: string) => capture(id, "w", `Idea ${id}`);

async function inProject(
  run: (setup: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
  followup = async (_input: { sessionId: string; prompt?: string }) => {},
) {
  const root = await mkdtemp(join(tmpdir(), "decision-review-"));
  try {
    await run(await fixture(root, followup));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function fixture(root: string, followup: (input: { sessionId: string; prompt?: string }) => Promise<void>) {
  const workspace = {
    id: "local",
    rootPath: root,
    providerState: "ready",
    executionKind: "local",
    capabilities: { files: "write" },
  };
  const sent: { sessionId: string; prompt?: string }[] = [];
  const [ctx] = makeCommandArgs({
    storage: createMemoryStorage(),
    params: {},
    overrides: {
      invocation: { source: "dashboard" },
      sessions: {
        get: async (id: string) => (id === "asking" ? { id } : null),
        followup: async (input: { sessionId: string; prompt?: string }) => {
          await followup(input);
          sent.push(input);
        },
      } as never,
      workspaces: { get: async () => workspace, getDefault: async () => workspace } as never,
    },
  });
  const book = bookFixture();
  Object.assign(book.rules[0], { status: "proposed", alternative: "Ask first." });
  Object.assign(book.rules[1], { status: "proposed" });
  await mkdir(dirname(join(root, BOOK_PATH)), { recursive: true });
  await writeFile(join(root, BOOK_PATH), serializeBook(book));
  const refs = book.rules.map((rule) => rule.ref);
  const answer = async (entry: Review, value: object, seen: object = {}) => {
    const { bookDigest, decisions } = await readBook(ctx);
    const version = decisions.find((item) => item.id === entry.decision)?.history.length ?? 0;
    const { id, at } = entry;
    const params = { workspaceId: "local", id, at, version, bookDigest, answer: value as never, ...seen };
    return commands["review.answer"].run(ctx, params);
  };
  const pending = async () => {
    const { reviews, decisions } = await readBook(ctx);
    return reviewQueue(reviews, decisions).map(({ item }) => item.id);
  };
  return { ctx, refs, sent, answer, pending };
}

test("the queue shows unanswered reviews of open ideas, longest waiting first", () => {
  const items = [idea("D-001"), idea("D-002"), { ...idea("D-003"), stage: "accepted" as const }];
  const entry = (id: string, at: string, extra = {}) => ({ ...review, id, decision: id, at, ...extra });
  const reviews = [
    entry("D-002", "2026-12-30T11:00:00.000Z"),
    entry("D-001", "2026-12-30T10:00:00.000Z"),
    entry("D-003", "2026-12-30T09:00:00.000Z"),
    entry("D-404", "2026-12-30T09:00:00.000Z"),
  ];
  expect(reviewQueue(reviews, items).map(({ item }) => item.id)).toEqual(["D-001", "D-002"]);
  const answered = { ...reviews[1], answer: { choice: "alternative" as const, at: review.at } };
  expect(reviewQueue([answered], items)).toEqual([]);
});

test("a question offers only possible choices, with the recommended one first and preselected", () => {
  const plain = idea("D-001");
  const labels = (item: typeof plain, entry: Review) =>
    toQuestion(item, entry).questions[0].options.map((o) => o.label);
  expect(labels(plain, review)).toEqual(["Accept", "Discard"]);
  expect(toQuestion(plain, review).delivery).toBeUndefined();
  const discard = { ...review, recommend: "discard" as const };
  expect(labels(plain, discard)).toEqual(["Discard (recommended)", "Accept"]);
  expect(toQuestion(plain, discard).delivery).toBe("async");
  // Designs and rule replacements are accepted on the page of the idea, so the queue leaves that choice out.
  expect(labels(tabExample("D-001", "w"), { ...review, recommend: "accept" })).toEqual([
    "Use the alternative",
    "Discard",
  ]);
  expect(toAnswer(plain, discard, "Discard (recommended)")).toEqual({ choice: "discard" });
  expect(toAnswer(plain, discard, "Only for teams")).toEqual({ choice: "other", feedback: "Only for teams" });
});

test("an agent adds context to an idea, and adding it again updates the waiting review", () =>
  inProject(async ({ ctx, refs, pending }) => {
    const add = (input: object) => commands["review.add"].run(ctx, { id: refs[0], context: "Why now", ...input });
    await expect(add({ id: "D-999" })).rejects.toThrow("Unknown idea");
    await expect(add({ id: refs[2] })).rejects.toThrow("not an open idea");
    await expect(add({ context: " " })).rejects.toThrow();
    await expect(add({ recommend: "maybe" })).rejects.toThrow();
    await expect(add({ id: refs[1], recommend: "alternative" })).rejects.toThrow("no alternative");
    await expect(add({ sessionId: "missing" })).rejects.toThrow("Session not found");
    const first = await add({ recommend: "accept", sessionId: "asking" });
    const second = await add({ context: "A better reason" });
    expect(second.id).toBe(first.id);
    const listed = await commands["review.list"].run(ctx, {});
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ decision: refs[0], title: "Rule 1", context: "A better reason" });
    expect(await pending()).toEqual([refs[0]]);
  }));

test("answers change the book at once and tell the session that asked", () =>
  inProject(async ({ ctx, refs, sent, answer, pending }) => {
    const add = (id: string, sessionId?: string) =>
      commands["review.add"].run(ctx, { id, context: "Why now", sessionId });
    const first = await add(refs[0], "asking");
    const second = await add(refs[1]);
    await expect(answer(first, { choice: "other", feedback: " " })).rejects.toThrow();
    await expect(answer(first, { choice: "accept" }, { at: "2020-01-01T00:00:00.000Z" })).rejects.toThrow(
      "review changed",
    );
    await expect(
      commands["review.answer"].run(
        { ...ctx, invocation: { source: "cli" } },
        { workspaceId: "local", id: first.id, at: first.at, version: 0, bookDigest: "", answer: { choice: "accept" } },
      ),
    ).rejects.toThrow("dashboard");
    expect(await answer(first, { choice: "accept" })).toEqual({ told: true });
    expect(await pending()).toEqual([refs[1]]);
    const book = await readBook(ctx);
    expect(book.rules[0]).toMatchObject({ status: "accepted", acceptedAt: expect.any(String) });
    expect(sent).toEqual([{ sessionId: "asking", prompt: expect.stringContaining("Answer: Accept") }]);
    await expect(answer(first, { choice: "discard" })).rejects.toThrow("already answered");
    expect(await answer(second, { choice: "discard" })).toEqual({ told: undefined });
    expect((await readBook(ctx)).rules.map((rule) => rule.ref)).not.toContain(refs[1]);
    expect(await commands["review.list"].run(ctx, {})).toEqual([]);
    expect(await commands["review.list"].run(ctx, { id: refs[0] })).toMatchObject([{ answer: { choice: "accept" } }]);
  }));

test("an answer in someone's own words leaves the idea open for the agent", () =>
  inProject(async ({ ctx, refs, answer, pending }) => {
    const entry = await commands["review.add"].run(ctx, { id: refs[0], context: "Why now" });
    await answer(entry, { choice: "other", feedback: "Only for teams" });
    expect(await pending()).toEqual([]);
    const { decisions, reviews } = await readBook(ctx);
    expect(decisions.find((item) => item.id === refs[0])?.stage).toBe("idea");
    expect(await commands["review.list"].run(ctx, {})).toMatchObject([{ answer: { feedback: "Only for teams" } }]);
    expect(reviewHistory(refs[0], reviews)).toEqual([
      { key: `${entry.id}:answer`, text: "Answered: Other", at: expect.any(String), detail: "Only for teams" },
      { key: `${entry.id}:review`, text: "Moved to review", at: entry.at, detail: "Why now" },
    ]);
    const again = await commands["review.add"].run(ctx, { id: refs[0], context: "Now only for teams" });
    expect(again.id).not.toBe(entry.id);
    expect(await pending()).toEqual([refs[0]]);
  }));

test("workspace ideas are accepted and discarded from the queue too", () =>
  inProject(async ({ ctx, answer, pending }) => {
    const add = async (text: string) => {
      const item = await decisionCommands["decisions.capture"].run(ctx, { workspaceId: "local", idea: text });
      return commands["review.add"].run(ctx, { id: item.id, context: "Why now" });
    };
    await answer(await add("One"), { choice: "accept" });
    await answer(await add("Two"), { choice: "discard" });
    expect(await pending()).toEqual([]);
    const stages = (await readBook(ctx)).decisions.slice(0, 2).map((item) => [item.id, item.stage]);
    expect(Object.fromEntries(stages)).toEqual({ "D-014": "accepted", "D-015": "discarded" });
  }));

test("an answer never applies to text the person did not see", () =>
  inProject(async ({ ctx, refs, answer, pending }) => {
    const item = await decisionCommands["decisions.capture"].run(ctx, { workspaceId: "local", idea: "One" });
    const local = await commands["review.add"].run(ctx, { id: item.id, context: "Why now" });
    const rule = await commands["review.add"].run(ctx, { id: refs[0], context: "Why now" });
    const { bookDigest } = await readBook(ctx);
    const proposal = { ...tabProposal, canvas: "", category: "Behavior" as const, ref: "", conflict: "" };
    const change = { type: "propose" as const, proposal };
    await decisionCommands["decisions.change"].run(ctx, { workspaceId: "local", id: item.id, version: 0, change });
    await decisionCommands["decisions.accept"].run(ctx, { workspaceId: "local", id: refs[1], bookDigest });
    for (const value of [{ choice: "accept" }, { choice: "discard" }, { choice: "other", feedback: "Shorter" }]) {
      await expect(answer(local, value, { version: 0 })).rejects.toThrow("changed");
      await expect(answer(rule, value, { bookDigest })).rejects.toThrow("changed");
    }
    expect((await pending()).sort()).toEqual([item.id, refs[0]].sort());
  }));

test("adding a review again never replaces an answer that arrives meanwhile", () =>
  inProject(async ({ ctx, refs, answer }) => {
    const entry = await commands["review.add"].run(ctx, { id: refs[0], context: "Why now" });
    const commit = ctx.storage.records.commit.bind(ctx.storage.records);
    let armed = true;
    ctx.storage.records.commit = async (group) => {
      if (armed) {
        armed = false;
        await answer(entry, { choice: "other", feedback: "Shorter" });
      }
      return commit(group);
    };
    await expect(commands["review.add"].run(ctx, { id: refs[0], context: "Again" })).rejects.toThrow("changed");
    expect((await readBook(ctx)).reviews).toMatchObject([{ context: "Why now", answer: { feedback: "Shorter" } }]);
  }));

test("two answers at the same time never replace each other", () =>
  inProject(async ({ ctx, refs, answer }) => {
    const entry = await commands["review.add"].run(ctx, { id: refs[0], context: "Why now" });
    const { commit } = ctx.storage.records;
    let armed = true;
    ctx.storage.records.commit = async (group) => {
      if (armed) {
        armed = false;
        await answer(entry, { choice: "other", feedback: "Shorter" });
      }
      return commit(group);
    };
    await answer(entry, { choice: "accept" });
    expect((await readBook(ctx)).reviews).toMatchObject([{ answer: { feedback: "Shorter" } }]);
  }));

test("an accepted idea keeps its answer when the agent changes its question meanwhile", () =>
  inProject(async ({ ctx, refs, answer }) => {
    const entry = await commands["review.add"].run(ctx, { id: refs[0], context: "Why now" });
    const { commit } = ctx.storage.records;
    let armed = true;
    ctx.storage.records.commit = async (group) => {
      if (armed) {
        armed = false;
        await commands["review.add"].run(ctx, { id: refs[0], context: "Again" });
      }
      return commit(group);
    };
    await answer(entry, { choice: "accept" });
    expect((await readBook(ctx)).reviews).toMatchObject([{ context: "Again", answer: { choice: "accept" } }]);
  }));

test("an answer is kept when the session that asked cannot be reached", () =>
  inProject(
    async ({ ctx, refs, answer, pending }) => {
      const entry = await commands["review.add"].run(ctx, { id: refs[0], context: "Why", sessionId: "asking" });
      expect(await answer(entry, { choice: "accept" })).toEqual({ told: false });
      expect(await pending()).toEqual([]);
    },
    async () => {
      throw new Error("Session is gone");
    },
  ));
