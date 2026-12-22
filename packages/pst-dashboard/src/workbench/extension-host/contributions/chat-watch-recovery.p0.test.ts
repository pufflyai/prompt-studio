import { expect, jest, test } from "bun:test";
import { chatRendererStreamFrames } from "pst-api-contracts";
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
  // Measure the scheduled backoff independently of other test work on the event loop.
  const schedule = setImmediate;
  const settle = () => new Promise<void>((done) => schedule(done));
  jest.useFakeTimers();
  const release = session.retain();
  try {
    await settle();
    for (const [attempt, delay] of [1000, 2000, 4000].entries()) {
      jest.advanceTimersByTime(delay - 1);
      await settle();
      expect(watches).toBe(attempt + 1);
      jest.advanceTimersByTime(1);
      await settle();
      expect(watches).toBe(attempt + 2);
    }
  } finally {
    jest.useRealTimers();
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
