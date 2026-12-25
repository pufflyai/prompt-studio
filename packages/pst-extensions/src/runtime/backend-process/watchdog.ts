import { createCpuBudget, observeWorkerUsage } from "./worker-usage";

/** Defaults, kept generous until they are calibrated on supported hardware (PS-525). */
export const WATCHDOG_DEFAULTS = {
  heartbeatMs: 5_000,
  /** A worker whose event loop does not answer for this long is treated as stuck, e.g. an endless loop. */
  unresponsiveMs: 60_000,
  cpuFraction: 0.5,
  cpuBurstMs: 6_000,
  memoryLimitBytes: 2 * 1024 * 1024 * 1024,
};

export type WatchdogOptions = Partial<typeof WATCHDOG_DEFAULTS>;

/** Worker heartbeats and kernel samples are independent. Only a reply proves responsiveness. */
export const createWatchdog = (
  ping: (seq: number) => void,
  terminate: (reason: string) => void,
  options: WatchdogOptions = {},
  pid?: number,
) => {
  const {
    heartbeatMs = WATCHDOG_DEFAULTS.heartbeatMs,
    unresponsiveMs = WATCHDOG_DEFAULTS.unresponsiveMs,
    cpuFraction = WATCHDOG_DEFAULTS.cpuFraction,
    cpuBurstMs = WATCHDOG_DEFAULTS.cpuBurstMs,
    memoryLimitBytes = WATCHDOG_DEFAULTS.memoryLimitBytes,
  } = options;
  const controller = new AbortController();
  const stop = () => {
    clearInterval(timer);
    controller.abort();
  };
  const fail = (reason: string) => {
    if (controller.signal.aborted) return;
    stop();
    terminate(reason);
  };
  const checkMemory = (rss: number) => {
    if (rss > memoryLimitBytes)
      fail(`The extension backend used ${Math.round(rss / 1024 / 1024)} MiB, over its memory limit, and was stopped.`);
  };

  let seq = 0;
  let lastAnswer = performance.now();
  let lastTick = lastAnswer;
  const timer = setInterval(() => {
    const now = performance.now();
    // A late tick means the host itself was blocked, so pongs may be waiting unread. Start over
    // instead of blaming the worker for the host's stall.
    if (now - lastTick > 2 * heartbeatMs) lastAnswer = now;
    lastTick = now;
    if (now - lastAnswer >= unresponsiveMs) {
      fail(`The extension backend did not respond for ${Math.round(unresponsiveMs / 1000)} s and was stopped.`);
      return;
    }
    ping(seq++);
  }, heartbeatMs);
  timer.unref?.();

  if (pid !== undefined) {
    const overBudget = createCpuBudget(cpuFraction, cpuBurstMs);
    void observeWorkerUsage(pid, Math.min(heartbeatMs, 500), controller.signal, (reading) => {
      checkMemory(reading.residentBytes);
      if (overBudget(performance.now(), reading.cpuTimeMs))
        fail("The extension backend exceeded its sustained CPU limit and was stopped.");
    }).catch((error) => {
      // Heartbeat and self-reported memory checks remain active without native diagnostics.
      if (!controller.signal.aborted) console.warn("[pst-extensions] Cannot sample extension worker usage", error);
    });
  }

  return {
    answered(rss: number) {
      lastAnswer = performance.now();
      checkMemory(rss);
    },
    stop,
  };
};
