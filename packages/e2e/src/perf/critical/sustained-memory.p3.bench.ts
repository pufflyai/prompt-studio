import { strict as assert } from "node:assert";
import { join } from "node:path";
import { runScenario, scenarioById } from "pstdio-benchmarks/writer";
import { sampleDesktopMemory } from "../desktop-memory-samples";
import { desktopWorkload } from "./desktop-lifecycle";

await runScenario("B5", (capture) =>
  desktopWorkload(capture, async (context) => {
    const workload = scenarioById("B5");
    assert(workload.id === "B5");
    const seeded = await context.seed();
    const cdp = await seeded.page.context().newCDPSession(seeded.page);
    await cdp.send("Performance.enable");
    const sampler = sampleDesktopMemory(
      context.sidecar,
      () => [context.desktopPid(), seeded.runtime.pid],
      join(process.env.BENCHMARK_EVIDENCE_DIR ?? "test-results/production-performance", "B5-memory.jsonl"),
      async () => {
        const { metrics } = await cdp.send("Performance.getMetrics");
        const value = metrics.find((entry) => entry.name === "JSHeapUsedSize")?.value;
        assert(value !== undefined && Number.isFinite(value), "Renderer heap counter missing");
        return value;
      },
      context.signal,
    );
    let closed = false;
    try {
      sampler.phase("settle");
      await Bun.sleep(workload.settleMs);
      sampler.phase("measure");
      const started = performance.now();
      for (let cycle = 0; cycle < workload.cycles; cycle++) {
        sampler.cycle(cycle);
        context.signal.throwIfAborted();
        await seeded.actions.conversation();
        await Bun.sleep(3_000);
        await seeded.actions.home();
        await seeded.actions.file();
        await Bun.sleep(3_000);
        await seeded.actions.home();
        await seeded.page.getByRole("button", { name: "Hide Bottom Panel", exact: true }).click();
        await Bun.sleep(3_000);
        await seeded.page.getByRole("button", { name: "Show Bottom Panel", exact: true }).click();
        const deadline = started + (cycle + 1) * workload.cycleMs;
        const remaining = deadline - performance.now();
        assert(remaining > 0, `Fixed memory cycle ${cycle} overran its 15-second slot`);
        // Timers can wake before a fractional deadline. Keep the fixed window complete.
        while (performance.now() < deadline) await Bun.sleep(Math.max(1, Math.ceil(deadline - performance.now())));
      }
      assert(performance.now() - started >= workload.durationMs);
      sampler.phase("after");
      await Bun.sleep(workload.sampleIntervalMs);
      closed = true;
      const memory = await sampler.close();
      capture.detail(memory.samplingError ? "incomplete-memory" : "memory", memory);
      assert.equal(memory.samplingError, undefined);
      assert.equal(memory.missingSamples, 0);
      assert.equal(memory.missingMs, 0);
      assert(memory.maximumGapMs <= 1_000, "Whole-app samples must cover at least 1 Hz");
      assert(memory.durationMs >= workload.durationMs, "Incomplete ten-minute memory window");
      assert(memory.averageBytes !== null && memory.rssPeakBytes !== null && memory.heapPeakBytes !== null);
      assert(memory.residentAverageBytes !== null, "Incomplete resident memory coverage");
      assert(memory.measuredPeakBytes !== null, "Incomplete native memory coverage");
      assert(memory.maximumProcessCount !== null, "Missing process count");
      assert.equal(memory.cycles.length, workload.cycles);
      assert(memory.cycles.every((cycle) => cycle.retainedBytes !== null));
      const retained = memory.cycles.map((cycle) => cycle.retainedBytes!);
      capture.record("native-average", memory.averageBytes);
      capture.record("native-peak", memory.measuredPeakBytes);
      capture.record("retained-growth", Math.max(...retained) - retained[0]!);
      capture.record("resident-average", memory.residentAverageBytes);
      capture.record("resident-peak", memory.rssPeakBytes);
      capture.record("js-heap-peak", memory.heapPeakBytes);
      capture.record("processes", memory.maximumProcessCount);
      capture.record("maximum-sample-gap", memory.maximumGapMs);
    } finally {
      if (!closed) capture.detail("incomplete-memory", await sampler.close());
      await cdp.detach();
    }
  }),
);
