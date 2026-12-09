import { expect, test } from "bun:test";
import { idleWebviewWorkers } from "./idle-webview-workers";

test("navigation workers start once at idle and cancellation retires the idle intent", async () => {
  const events = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const callbacks = new Map<number, IdleRequestCallback>();
  let id = 0;
  const target = Object.assign(events, {
    document,
    requestIdleCallback(callback: IdleRequestCallback) {
      callbacks.set(++id, callback);
      return id;
    },
    cancelIdleCallback(key: number) {
      callbacks.delete(key);
    },
  }) as unknown as Window;
  let calls = 0;
  let signal: AbortSignal | undefined;
  const warmup = idleWebviewWorkers(async (value) => {
    calls++;
    signal = value;
  }, target);
  expect(calls).toBe(0);
  target.dispatchEvent(new Event("pointerdown"));
  expect(callbacks.size).toBe(1);
  callbacks.values().next().value!({ didTimeout: false, timeRemaining: () => 10 });
  target.dispatchEvent(new Event("keydown"));
  expect(calls).toBe(1);
  warmup.dispose();
  expect(signal?.aborted).toBe(true);
  const cancelled = idleWebviewWorkers(async () => {
    calls++;
  }, target);
  cancelled.dispose();
  expect(callbacks.size).toBe(0);
});
