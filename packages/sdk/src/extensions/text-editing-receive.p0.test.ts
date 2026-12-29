import { expect, test } from "bun:test";
import { textEditingSessionFixture } from "./text-editing-session.test-fixture";

test("queued renderer edits flush before remote text embedded in a durable acknowledgement is applied", async () => {
  const f = await textEditingSessionFixture();
  let pendingRenderer = true;
  let firstReply = true;
  f.beforeAck(() => {
    if (!firstReply) return;
    firstReply = false;
    f.document.getText("content").insert(0, "peer ");
  });
  const stop = f.session.beforeReceive(() => {
    if (!pendingRenderer) return;
    pendingRenderer = false;
    expect(f.session.getSnapshot().text.toString()).toBe("local source");
    f.session.transact((text) => text.insert(text.length, " deferred"));
  });
  try {
    f.session.transact((text) => text.insert(0, "local "));
    await f.session.flush();
    await f.session.flush();
    expect(f.document.getText("content").toString()).toBe("peer local source deferred");
    expect(f.session.getSnapshot().pending).toBe(false);
    expect(f.frames).toHaveLength(2);
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("a refused incoming snapshot can be delivered at the same event version after its renderer hook is removed", async () => {
  const f = await textEditingSessionFixture();
  const stop = f.session.beforeReceive(() => {
    throw new Error("Pending renderer could not flush");
  });
  try {
    f.document.getText("content").insert(0, "peer ");
    const event = { type: "snapshot", version: 1, snapshot: await f.snapshot() };
    expect(() => f.emit(event)).toThrow("Pending renderer could not flush");
    expect(f.session.getSnapshot().text.toString()).toBe("source");
    stop();
    f.emit(event);
    expect(f.session.getSnapshot().text.toString()).toBe("peer source");
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("a renderer failure before applying a durable receipt retains its authored fence for idempotent retry", async () => {
  const f = await textEditingSessionFixture();
  const stop = f.session.beforeReceive(() => {
    throw new Error("Renderer flush interrupted");
  });
  try {
    f.session.transact((text) => text.insert(0, "local "));
    await expect(f.session.flush()).rejects.toThrow("Renderer flush interrupted");
    expect(f.session.getSnapshot().pending).toBe(true);
    expect(f.document.getText("content").toString()).toBe("local source");
    stop();
    await f.session.retry();
    expect(f.session.getSnapshot().pending).toBe(false);
    expect(f.document.getText("content").toString()).toBe("local source");
    expect(f.sequences).toEqual([1, 1]);
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("recursive incoming delivery cannot mutate text while its renderer flush is in progress", async () => {
  const f = await textEditingSessionFixture();
  f.document.getText("content").insert(0, "peer ");
  const event = { type: "snapshot", version: 1, snapshot: await f.snapshot() };
  const stop = f.session.beforeReceive(() => f.emit({ ...event, version: 2 }));
  try {
    expect(() => f.emit(event)).toThrow();
    expect(f.session.getSnapshot().text.toString()).toBe("source");
    stop();
    f.emit(event);
    expect(f.session.getSnapshot().text.toString()).toBe("peer source");
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("rejecting an asynchronous receive handler also owns its rejected promise", async () => {
  const module = new URL("./text-editing-replica.ts", import.meta.url).href;
  const child = Bun.spawn(
    [
      process.execPath,
      "--eval",
      `const {createTextReceiveHandlers}=await import(${JSON.stringify(module)});
       const handlers=createTextReceiveHandlers();
       handlers.add(async()=>{throw new Error("Rejected async renderer");});
       let refused=false;
       try { handlers.run(); } catch (error) { refused=error.code==="source_unavailable"; }
       if (!refused) throw new Error("Async receive handler was not refused");
       await new Promise(resolve=>setImmediate(resolve));`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const stderr = await new Response(child.stderr).text();
  expect({ exitCode: await child.exited, stderr }).toEqual({ exitCode: 0, stderr: "" });
});

test("a newer access check can lock the editor without replacing newer text", async () => {
  const f = await textEditingSessionFixture();
  const prior = await f.snapshot();
  f.session.transact((text) => text.insert(0, "later "));
  await f.session.flush();
  const calls: unknown[] = [];
  const stop = f.session.beforeReceive((context) => {
    expect(f.session.getSnapshot().editable).toBe(true);
    calls.push(context);
  });
  try {
    f.emit({ type: "snapshot", version: 1, snapshot: { ...prior, editable: false, accessVersion: 2 } });
    expect(calls).toEqual([{ textChanged: false, historyChanged: false, editableChanged: true }]);
    expect(f.session.getSnapshot().editable).toBe(false);
    expect(f.session.getSnapshot().text.toString()).toBe("later source");
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("an interrupted renderer flush leaves the previous permission check in effect", async () => {
  const f = await textEditingSessionFixture();
  const snapshot = { ...(await f.snapshot()), editable: false };
  const stop = f.session.beforeReceive(() => {
    throw new Error("Cannot flush yet");
  });
  try {
    expect(() => f.emit({ type: "snapshot", version: 1, snapshot: { ...snapshot, accessVersion: 3 } })).toThrow(
      "Cannot flush yet",
    );
    expect(f.session.getSnapshot().editable).toBe(true);
    stop();
    f.emit({ type: "snapshot", version: 2, snapshot: { ...snapshot, accessVersion: 2 } });
    expect(f.session.getSnapshot().editable).toBe(false);
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});

test("a fresh writable replay clears a read-only refusal without reverting peer edits", async () => {
  const f = await textEditingSessionFixture();
  const prior = await f.snapshot();
  try {
    f.document.getText("content").insert(0, "peer ");
    f.emit({
      type: "snapshot",
      version: 1,
      snapshot: { ...(await f.snapshot()), revision: 2, editable: false, accessVersion: 3 },
    });
    f.emit({ type: "error", error: { code: "source_read_only", message: "Read only", retryable: false } });
    f.emit({ type: "snapshot", version: 2, snapshot: { ...prior, accessVersion: 2 } });
    expect(f.session.getSnapshot().error?.code).toBe("source_read_only");
    f.emit({ type: "snapshot", version: 3, snapshot: { ...prior, accessVersion: 4 } });
    expect(f.session.getSnapshot().editable).toBe(true);
    expect(f.session.getSnapshot().connected).toBe(true);
    expect(f.session.getSnapshot().error).toBeUndefined();
    expect(f.session.getSnapshot().text.toString()).toBe("peer source");
    expect(f.session.createDraft().cancel()).toBe(true);
  } finally {
    await f.session.close();
    f.document.destroy();
  }
});

test("a delayed writable acknowledgement does not signal a permission change after revocation", async () => {
  const f = await textEditingSessionFixture();
  const contexts: boolean[] = [];
  const stop = f.session.beforeReceive((context) => {
    if (context) contexts.push(context.editableChanged);
  });
  f.hold(async (reply) => {
    if (!reply) throw new Error("Missing submit reply");
    reply.accessVersion = 2;
    f.emit({ type: "snapshot", version: 1, snapshot: { ...reply, editable: false, accessVersion: 3 } });
  });
  try {
    f.session.transact((text) => text.insert(0, "local "));
    await f.session.flush();
    expect(f.session.getSnapshot().editable).toBe(false);
    expect(contexts).toEqual([true, false, false]);
  } finally {
    stop();
    await f.session.close();
    f.document.destroy();
  }
});
