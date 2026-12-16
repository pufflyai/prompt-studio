import { expect, test } from "bun:test";
import { chatRendererStreamFrames } from "pstdio-api-contracts";
import { createChatSession } from "./chat-session";

const message = (text: string) => ({ id: text, role: "assistant" as const, parts: [{ type: "text" as const, text }] });
const untilAborted = (signal: AbortSignal) =>
  new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));

test("a conversation watch that ends while the conversation is open reconnects and keeps updating", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: (signal) => ({
      async *[Symbol.asyncIterator]() {
        // The first observation ends without an error, as when its command stops on the host.
        if (++watches === 1) {
          yield { revision: 0, snapshot: { messages: [message("before")] } };
          return;
        }
        yield { revision: 0, snapshot: { messages: [message("before"), message("live reply")] } };
        await untilAborted(signal);
      },
    }),
  });
  const release = session.retain();
  try {
    await Bun.sleep(1100);
    expect(watches).toBe(2);
    expect(session.getSnapshot().messages?.map((item) => item.id)).toEqual(["before", "live reply"]);
    expect(session.getSnapshot().error).toBeUndefined();
  } finally {
    release();
    await session.dispose();
  }
});

test("a failed conversation watch recovers by itself and clears its error once events arrive", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: (signal) => ({
      async *[Symbol.asyncIterator]() {
        if (++watches === 1) {
          yield { revision: 0, snapshot: { messages: [message("before")] } };
          throw new Error("Session stream stopped responding");
        }
        yield { revision: 0, snapshot: { messages: [message("before"), message("live reply")] } };
        await untilAborted(signal);
      },
    }),
  });
  const release = session.retain();
  try {
    await Bun.sleep(0);
    expect(session.getSnapshot().error).toBe("Session stream stopped responding");
    await Bun.sleep(1100);
    expect(watches).toBe(2);
    expect(session.getSnapshot().messages?.map((item) => item.id)).toEqual(["before", "live reply"]);
    expect(session.getSnapshot().error).toBeUndefined();
  } finally {
    release();
    await session.dispose();
  }
});

test("a watch that keeps ending backs off instead of reconnecting in a tight loop", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: () => ({
      async *[Symbol.asyncIterator]() {
        watches++;
        yield { revision: 0, snapshot: { messages: [] } };
      },
    }),
  });
  const release = session.retain();
  try {
    // Delays of 1 s then 2 s allow exactly two reconnects within 3.5 s.
    await Bun.sleep(3500);
    expect(watches).toBe(3);
  } finally {
    release();
    await session.dispose();
  }
});

test("an error from several failures in a row clears once events arrive again", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: (signal) => ({
      async *[Symbol.asyncIterator]() {
        const attempt = ++watches;
        if (attempt < 3) throw new Error(`down ${attempt}`);
        yield { revision: 0, snapshot: { messages: [message("live reply")] } };
        await untilAborted(signal);
      },
    }),
  });
  const release = session.retain();
  try {
    await Bun.sleep(1100);
    expect(session.getSnapshot().error).toBe("down 2");
    await Bun.sleep(2100);
    expect(watches).toBe(3);
    expect(session.getSnapshot().messages?.map((item) => item.id)).toEqual(["live reply"]);
    expect(session.getSnapshot().error).toBeUndefined();
  } finally {
    release();
    await session.dispose();
  }
});

test("a watch the contribution cannot stream is not retried", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: () => {
      watches++;
      throw Object.assign(new Error("This host cannot stream native conversations."), {
        code: "chat_stream_unsupported",
      });
    },
  });
  const release = session.retain();
  try {
    await Bun.sleep(1200);
    expect(watches).toBe(1);
    expect(session.getSnapshot().error).toBe("This host cannot stream native conversations.");
  } finally {
    release();
    await session.dispose();
  }
});

test("a watch that ends mid-event and then succeeds still reconnects", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: (signal) => {
      if (++watches === 1)
        return Object.assign(
          (async function* () {
            // Only the first frame of a fragmented snapshot arrives before the stream ends.
            yield [...chatRendererStreamFrames({ revision: 0, snapshot: { notice: "x".repeat(80 * 1024) } })][0];
          })(),
          { result: Promise.resolve({ ok: true }) },
        );
      return {
        async *[Symbol.asyncIterator]() {
          yield { revision: 0, snapshot: { messages: [message("live reply")] } };
          await untilAborted(signal);
        },
      };
    },
  });
  const release = session.retain();
  try {
    await Bun.sleep(1200);
    expect(watches).toBe(2);
    expect(session.getSnapshot().messages?.map((item) => item.id)).toEqual(["live reply"]);
    expect(session.getSnapshot().error).toBeUndefined();
  } finally {
    release();
    await session.dispose();
  }
});

test("a watch whose command is briefly missing retries at the slowest pace", async () => {
  let watches = 0;
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: () => {
      watches++;
      throw Object.assign(new Error("Command not found: watch"), { code: "command_not_found" });
    },
  });
  const release = session.retain();
  try {
    await Bun.sleep(1200);
    // A reloading extension gets time to come back instead of a retry every second.
    expect(watches).toBe(1);
    expect(session.getSnapshot().error).toBe("Command not found: watch");
  } finally {
    release();
    await session.dispose();
  }
});

test("returning to a running reply observes intervening updates without replacing its watch", async () => {
  const update = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const signals: AbortSignal[] = [];
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: async function* (signal) {
      signals.push(signal);
      yield { revision: 0, snapshot: { streaming: true, messages: [message("first")] } };
      await update.promise;
      yield { revision: 1, snapshot: { messages: [message("next")] } };
      await finish.promise;
      yield { revision: 2, snapshot: { streaming: false, messages: [message("complete")] } };
      if (!signal.aborted) await untilAborted(signal);
    },
  });
  try {
    const leave = session.retain();
    await Bun.sleep(0);
    leave();
    const seen: string[] = [];
    const unsubscribe = session.subscribeToView(() => seen.push(session.getViewSnapshot().messages[0]!.id));
    update.resolve();
    await Bun.sleep(0);
    expect(session.getSnapshot().messages[0]?.id).toBe("next");
    expect(seen).toEqual([]);
    const leaveAgain = session.retain();
    expect(seen).toEqual(["next"]);
    unsubscribe();
    expect(session.getSnapshot().messages[0]?.id).toBe("next");
    expect(signals).toHaveLength(1);
    leaveAgain();
    finish.resolve();
    await Bun.sleep(0);
    expect(session.getSnapshot().messages[0]?.id).toBe("complete");
    expect(signals[0].aborted).toBe(true);
    expect(session.active()).toBe(false);
  } finally {
    update.resolve();
    finish.resolve();
    await session.dispose();
  }
});

test("a dropped watch with no readers releases its resources until the next visit", async () => {
  const drop = Promise.withResolvers<void>();
  const signals: AbortSignal[] = [];
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: async function* (signal) {
      signals.push(signal);
      yield { revision: 0, snapshot: { streaming: true, messages: [message("first")] } };
      await drop.promise;
    },
  });
  try {
    const leave = session.retain();
    await Bun.sleep(0);
    leave();
    expect(signals[0].aborted).toBe(false);
    drop.resolve();
    await Bun.sleep(0);
    expect(signals[0].aborted).toBe(true);
    const close = session.retain();
    expect(signals).toHaveLength(2);
    close();
    session.suspend();
    expect(signals[1].aborted).toBe(true);
  } finally {
    drop.resolve();
    await session.dispose();
  }
});

test("suspension aborts a live reply retained across a view switch", async () => {
  const started = Promise.withResolvers<AbortSignal>();
  const session = createChatSession({
    query: async () => ({}),
    action: async () => undefined,
    watch: async function* (signal) {
      yield { revision: 0, snapshot: { streaming: true, messages: [message("running")] } };
      started.resolve(signal);
      await untilAborted(signal);
    },
  });
  const leave = session.retain();
  try {
    const signal = await started.promise;
    leave();
    expect(signal.aborted).toBe(false);
    session.suspend();
    expect(signal.aborted).toBe(true);
  } finally {
    leave();
    await session.dispose();
  }
});

test("returning to a running reply cannot insert the same message from both a query and a patch", async () => {
  const started = Promise.withResolvers<void>();
  const patch = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  const session = createChatSession({
    query: async () => ({ messages: [message("a"), message("b")], notice: "refreshed" }),
    action: async () => undefined,
    watch: async function* (signal) {
      yield { revision: 0, snapshot: { streaming: true, messages: [message("a")] } };
      started.resolve();
      await patch.promise;
      delivered.resolve();
      yield { revision: 1, patch: { op: "add", path: "/messages/1", value: message("b") } };
      if (!signal.aborted) await untilAborted(signal);
    },
  });
  const leave = session.retain();
  try {
    await started.promise;
    leave();
    session.query.invalidate();
    const close = session.retain();
    await Bun.sleep(0);
    expect(session.getSnapshot().conversation.notice).toBe("refreshed");
    patch.resolve();
    await delivered.promise;
    await Bun.sleep(0);
    expect(session.getSnapshot().messages.map((item) => item.id)).toEqual(["a", "b"]);
    close();
  } finally {
    patch.resolve();
    leave();
    await session.dispose();
  }
});

for (const state of [{ turnIdle: true }, { approval: { id: "request", title: "Continue?", choices: [] } }]) {
  test(`a hidden reply releases its watch on ${Object.keys(state)[0]} even while streaming`, async () => {
    const started = Promise.withResolvers<AbortSignal>();
    const block = Promise.withResolvers<void>();
    const session = createChatSession({
      query: async () => ({}),
      action: async () => undefined,
      watch: async function* (signal) {
        yield { revision: 0, snapshot: { streaming: true, messages: [message("running")] } };
        started.resolve(signal);
        await block.promise;
        yield { revision: 1, snapshot: state };
        if (!signal.aborted) await untilAborted(signal);
      },
    });
    const leave = session.retain();
    try {
      const signal = await started.promise;
      leave();
      expect(signal.aborted).toBe(false);
      block.resolve();
      await Bun.sleep(0);
      expect(signal.aborted).toBe(true);
    } finally {
      block.resolve();
      leave();
      await session.dispose();
    }
  });
}

test("late replacements on a retained stream cannot roll back a newer full transcript", async () => {
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  const current = [{ ...message("final"), id: "a" }, message("b")];
  let watches = 0;
  let refreshed = false;
  const session = createChatSession({
    query: async () => (refreshed ? { messages: current } : {}),
    action: async () => undefined,
    watch: async function* (signal) {
      if (++watches === 1) {
        yield { revision: 0, snapshot: { streaming: true, messages: [message("a")] } };
        started.resolve();
        await delayed.promise;
        delivered.resolve();
        yield { revision: 1, patch: { op: "replace", path: "/messages/0", value: { ...message("middle"), id: "a" } } };
      } else {
        yield { revision: 0, snapshot: { streaming: true, messages: current } };
        yield { revision: 1, patch: { op: "add", path: "/messages/2", value: message("c") } };
      }
      if (!signal.aborted) await untilAborted(signal);
    },
  });
  const leave = session.retain();
  try {
    await started.promise;
    leave();
    refreshed = true;
    session.query.invalidate();
    const close = session.retain();
    await Bun.sleep(0);
    delayed.resolve();
    await delivered.promise;
    await Bun.sleep(0);
    expect(session.getSnapshot().conversation.messages).toEqual([...current, message("c")]);
    close();
  } finally {
    delayed.resolve();
    leave();
    await session.dispose();
  }
});

for (const delivery of ["blocking", "async"]) {
  test(`hidden replies keep asynchronous questions and release blocking questions (${delivery})`, async () => {
    const started = Promise.withResolvers<AbortSignal>();
    const question = {
      type: "tool",
      tool: "question",
      callId: "question",
      status: "running",
      state: {
        input: {
          ...(delivery === "async" ? { delivery } : {}),
          questions: [{ question: "Continue?", options: ["Yes", "No"] }],
        },
      },
    };
    const session = createChatSession({
      query: async () => ({}),
      action: async () => undefined,
      watch: async function* (signal) {
        yield { revision: 0, snapshot: { streaming: true, messages: [{ ...message("a"), parts: [question] }] } };
        started.resolve(signal);
        if (!signal.aborted) await untilAborted(signal);
      },
    });
    const leave = session.retain();
    try {
      const signal = await started.promise;
      leave();
      expect(signal.aborted).toBe(delivery !== "async");
    } finally {
      leave();
      await session.dispose();
    }
  });
}
