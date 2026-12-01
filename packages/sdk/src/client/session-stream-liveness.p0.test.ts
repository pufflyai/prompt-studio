import { afterEach, beforeEach, expect, jest, spyOn, test } from "bun:test";
import { createSessionStreamTransport } from "./session-stream";

const encoder = new TextEncoder();
const sse = (event: string, data: unknown) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

const tick = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers();
  spyOn(performance, "now").mockImplementation(() => Date.now());
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const transport = (heartbeatMs?: number) => {
  const signals: AbortSignal[] = [];
  const timers: ReturnType<typeof setInterval>[] = [];
  const streams = createSessionStreamTransport((async () => undefined) as never, {
    baseUrl: "http://session-api.test",
    fetch: (async (_url, init) => {
      signals.push(init!.signal!);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(sse("connected", { connection_id: `c${signals.length}` }));
            if (heartbeatMs)
              timers.push(setInterval(() => controller.enqueue(sse("heartbeat", { timestamp: 0 })), heartbeatMs));
          },
        }),
      );
    }) as typeof fetch,
  });
  return { streams, signals, stop: () => timers.forEach(clearInterval) };
};

test("a session stream that stops sending heartbeats fails its subscribers so they can reconnect", async () => {
  const f = transport();
  const errors: unknown[] = [];
  const subscription = f.streams.subscribe("session", { onEvent: () => {}, onError: (error) => errors.push(error) });
  try {
    await tick();
    jest.advanceTimersByTime(35_000);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("Session stream stopped responding");
    expect(f.signals[0]!.aborted).toBe(true);
  } finally {
    subscription.close();
  }
});

test("a session stream that keeps sending heartbeats stays open", async () => {
  const f = transport(8_000);
  const errors: unknown[] = [];
  const subscription = f.streams.subscribe("session", { onEvent: () => {}, onError: (error) => errors.push(error) });
  try {
    await tick();
    for (let i = 0; i < 5; i++) {
      jest.advanceTimersByTime(8_000);
      await tick();
    }
    expect(errors).toEqual([]);
    expect(f.signals).toHaveLength(1);
    expect(f.signals[0]!.aborted).toBe(false);
  } finally {
    subscription.close();
    f.stop();
  }
});
