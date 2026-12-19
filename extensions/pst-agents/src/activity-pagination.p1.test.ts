import { expect, test } from "bun:test";
import { CommandOutcomeError } from "@pstdio/sdk/extensions";
import { activityList, activitySubmit } from "./agent-ui";
import { runIndex } from "./indexes";
import { routineFixture } from "./routine.test-fixture";
import { readPages } from "./ui/model";

test("loading older Activity restarts the requested window when a new message invalidates the cursor", async () => {
  const { ctx, agent } = await routineFixture();
  const agentId = agent.id;
  await ctx.storage.records.defineIndexes([runIndex]);
  let threadId: string | undefined;
  async function send(index: number) {
    const run = await activitySubmit.run(ctx, { agentId, threadId, key: String(index), prompt: String(index) });
    threadId ??= run.id;
  }
  for (let index = 0; index < 13; index++) await send(index);
  const read = (cursor?: string) => activityList.run(ctx, { agentId, threadId, cursor });
  const first = await read();
  await send(13);
  const calls: (string | undefined)[] = [];
  const page = await readPages(
    async (cursor) => {
      calls.push(cursor);
      return read(cursor);
    },
    2,
    first,
  );
  expect(calls).toEqual([first.nextCursor, undefined, expect.any(String)]);
  expect(page.items.map(({ markdown }) => markdown)).toEqual(Array.from({ length: 14 }, (_, i) => String(13 - i)));
  expect(page.nextCursor).toBeNull();
});

test("a stale command during refresh discards partial results and refreshes the page metadata", async () => {
  let revision = 1;
  const page = await readPages(async (cursor) => {
    if (cursor && revision === 1) {
      revision++;
      throw new CommandOutcomeError({ ok: false, status: "error", reason: "Query cursor is stale; restart the query" });
    }
    return { items: [{ id: cursor ?? "first", revision }], revision, nextCursor: cursor ? null : "second" };
  }, 2);
  expect(page).toEqual({
    revision: 2,
    items: [
      { id: "first", revision: 2 },
      { id: "second", revision: 2 },
    ],
    nextCursor: null,
  });
});

test("pagination bounds repeated conflicts and propagates other failures immediately", async () => {
  for (const [message, expected] of [
    ["Query cursor is stale; restart the query", 3],
    ["Permission denied", 1],
  ] as const) {
    let starts = 0;
    const pending = readPages(async (cursor) => {
      if (cursor) throw new Error(message);
      starts++;
      return { items: [{ id: "first" }], nextCursor: "second" };
    }, 2);
    await expect(pending).rejects.toThrow(message);
    expect(starts).toBe(expected);
  }
});
