import { expect, test } from "bun:test";
import { createWatchdog, WATCHDOG_DEFAULTS } from "./watchdog";
import { createCpuBudget } from "./worker-usage";

test("a host that was blocked does not blame a worker whose answers are still unread", async () => {
  const reasons: string[] = [];
  let watchdog: ReturnType<typeof createWatchdog> | undefined;
  // The worker answers every ping on the next turn of the host's event loop.
  watchdog = createWatchdog(
    () => setTimeout(() => watchdog?.answered(0), 0),
    (reason) => reasons.push(reason),
    { heartbeatMs: 20, unresponsiveMs: 100 },
  );
  try {
    await Bun.sleep(60);
    const until = performance.now() + 300;
    while (performance.now() < until);
    await Bun.sleep(100);
    expect(reasons).toEqual([]);
  } finally {
    watchdog.stop();
  }
});

test("a worker that stops answering is stopped", async () => {
  const reasons: string[] = [];
  const stopped = Promise.withResolvers<void>();
  const watchdog = createWatchdog(
    () => {},
    (reason) => {
      reasons.push(reason);
      stopped.resolve();
    },
    { heartbeatMs: 20, unresponsiveMs: 100 },
  );
  try {
    // A delayed host tick restarts the watchdog. Wait for the stop signal within Bun's test timeout.
    await stopped.promise;
    // Keep observing for another five heartbeats so duplicate termination is detected.
    await Bun.sleep(100);
    expect(reasons).toHaveLength(1);
  } finally {
    watchdog.stop();
  }
});

test("an omitted limit keeps the default memory limit", () => {
  const reasons: string[] = [];
  const watchdog = createWatchdog(
    () => {},
    (reason) => reasons.push(reason),
    { memoryLimitBytes: undefined },
  );
  try {
    watchdog.answered(1);
    expect(reasons).toEqual([]);
  } finally {
    watchdog.stop();
  }
});

test("short CPU bursts recover but idle time cannot buy an unlimited burst", () => {
  const overBudget = createCpuBudget(0.8, 6000);
  expect(overBudget(0, 0)).toBe(false);
  expect(overBudget(25000, 25000)).toBe(false);
  expect(overBudget(125000, 25000)).toBe(false);
  expect(overBudget(155000, 55000)).toBe(false);
  expect(overBudget(155500, 55500)).toBe(true);
});

test("a worker using 80% of a core under contention still exhausts the default burst", () => {
  const overBudget = createCpuBudget(WATCHDOG_DEFAULTS.cpuFraction, WATCHDOG_DEFAULTS.cpuBurstMs);
  expect(overBudget(0, 0)).toBe(false);
  expect(overBudget(5000, 5000)).toBe(false);
  expect(overBudget(15000, 12000)).toBe(false);
  expect(overBudget(25000, 20000)).toBe(true);
});

test("late replies after termination or normal shutdown do not stop the worker twice", () => {
  const reasons: string[] = [];
  const start = () =>
    createWatchdog(
      () => {},
      (reason) => reasons.push(reason),
      { memoryLimitBytes: 1 },
    );
  const failed = start();
  failed.answered(2);
  failed.answered(2);
  const stopped = start();
  stopped.stop();
  stopped.answered(2);
  expect(reasons).toHaveLength(1);
});
