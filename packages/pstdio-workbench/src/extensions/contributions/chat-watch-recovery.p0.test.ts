import { expect, test } from "bun:test";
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
