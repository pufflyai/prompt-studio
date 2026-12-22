import { expect, test } from "bun:test";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { commands } from "./index";
import { foundThread, setup } from "./test-context";

test("a run keeps a complete snapshot through deduplication, status changes and idea edits", async () => {
  const { ctx, close } = setup();
  try {
    const { runId } = await commands["run-daily"].run(ctx, {});
    const input = foundThread(runId);
    input.snapshot.post.body = "項".repeat(400000);
    const { id, created } = await commands["save-thread"].run(ctx, { input });
    expect(created).toBe(true);
    const read = ctx.storage.assets.read;
    ctx.storage.assets.read = async () => {
      throw new Error("Unrelated lookup opened a snapshot");
    };
    expect(await commands["save-thread"].run(ctx, { input })).toEqual({ id, created: false });
    expect((await commands["list-answered"].run(ctx, {})).threads.length).toBe(0);
    ctx.storage.assets.read = read;
    const stage = ctx.storage.assets.stage;
    ctx.storage.assets.stage = async () => {
      throw new Error("Status update restaged a snapshot");
    };
    await commands["set-thread-status"].run(ctx, { id, status: "answered" });
    ctx.storage.assets.stage = stage;
    const body = "文".repeat(420000);
    const idea = await commands["save-idea"].run(ctx, { input: { threadId: id, runId, body, replyTo: "c1" } });
    await commands["set-idea-status"].run(ctx, { id: idea.id, status: "saved" });
    const result = await commands["get-thread"].run(ctx, { id });
    expect(result.thread.snapshot?.post.body === input.snapshot.post.body).toBe(true);
    expect(result.ideas[0]?.body === body).toBe(true);
    expect(result.ideas[0]?.status).toBe("saved");
    const row = await ctx.storage.records.get(projectCollectionItemId(ctx.projectId, "threads", id));
    expect(row?.value.$asset).toBeDefined();
    expect(JSON.stringify(row?.value).includes("項")).toBe(false);
  } finally {
    await close();
  }
});

test("a channel paused before import can be resumed and paused again", async () => {
  const { ctx, close } = setup();
  try {
    const id = "hn";
    const records = ctx.storage.records;
    await records.commit({
      operationId: "import",
      edits: [
        {
          id: projectCollectionItemId(ctx.projectId, "paused-channels", id),
          kind: "paused-channels",
          replace: { value: { id }, sortOrder: null },
        },
      ],
    });
    const read = () => commands["get-channel-state"].run(ctx, {});
    expect((await read()).pausedChannelIds).toEqual([id]);
    for (const paused of [false, true]) {
      await commands["set-channel-paused"].run(ctx, { id, paused });
      expect((await read()).pausedChannelIds).toEqual(paused ? [id] : []);
    }
  } finally {
    await close();
  }
});

test("a channel resumed before the upgrade can be paused after import", async () => {
  const { ctx, close } = setup();
  try {
    const id = "hn";
    const old = projectCollectionItemId(ctx.projectId, "paused-channels", id);
    await ctx.storage.records.commit({
      operationId: "paused",
      edits: [{ id: old, kind: "paused-channels", replace: { value: { id } } }],
    });
    await ctx.storage.records.commit({
      operationId: "resumed",
      edits: [{ id: old, kind: "paused-channels", delete: true }],
    });
    await commands["set-channel-paused"].run(ctx, { id, paused: true });
    expect((await commands["get-channel-state"].run(ctx, {})).pausedChannelIds).toEqual([id]);
    expect(await ctx.storage.records.deletion(old)).toBe("deleted");
  } finally {
    await close();
  }
});
