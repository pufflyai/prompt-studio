import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import type { KernelProcessReading } from "pstdio-diagnostics";
import { proportionalMemory } from "./critical/linux-proportional-memory";
import { memoryWindow } from "./critical/memory-window";
import { readProcessTable } from "./critical/owned-processes";

const retireGenerations = (identities: Map<number, string>, pids: Iterable<number>) =>
  [...pids].flatMap((pid) => {
    const processStartId = identities.get(pid);
    identities.delete(pid);
    return processStartId ? [{ pid, processStartId }] : [];
  });

export const ownedProcessTree = async (
  processes: number[][],
  roots: number[],
  identities: Map<number, string>,
  read: (pid: number) => Promise<KernelProcessReading | null>,
) => {
  const live = new Set(processes.map(([pid]) => pid!));
  const priorReadings = new Map<number, KernelProcessReading | null>();
  const reused = new Set<number>();
  // Root generations stay pinned; positively exited descendants no longer own a PID.
  const retired = retireGenerations(
    identities,
    [...identities.keys()].filter((pid) => !live.has(pid) && !roots.includes(pid)),
  );
  for (const [pid, identity] of identities) {
    if (!live.has(pid)) continue;
    const reading = await read(pid);
    if (reading && reading.processStartId !== identity) {
      reused.add(pid);
    } else priorReadings.set(pid, reading);
  }
  const owned = new Set(roots.filter((pid) => live.has(pid) && !reused.has(pid)));
  for (const pid of identities.keys()) if (live.has(pid) && !reused.has(pid)) owned.add(pid);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const [pid, parent] of processes)
      if (owned.has(parent!) && !owned.has(pid!) && !reused.has(pid!)) {
        owned.add(pid!);
        expanded = true;
      }
  }
  return { live, owned, priorReadings, reused, retired };
};

/** Use the packaged sidecar's kernel sampler, outside the observed app's process tree. */
export const sampleDesktopMemory = (
  sidecar: string,
  roots: () => number[],
  output: string,
  heap?: () => Promise<number>,
) => {
  const nativeMemory = {
    darwin: { field: "physicalFootprintBytes", label: "macOS physical footprint including compressed memory" },
    linux: { field: "residentBytes", label: "Linux resident set bytes" },
    win32: { field: "privateCommittedBytes", label: "Windows private committed bytes" },
  } as const;
  const native = nativeMemory[process.platform as keyof typeof nativeMemory];
  if (!native) throw new Error(`Unsupported memory host: ${process.platform}`);
  const { field: memoryField, label: metric } = native;
  const observer = spawn(sidecar, ["performance-observer"], { stdio: ["pipe", "pipe", "ignore"] });
  const lines = createInterface({ input: observer.stdout });
  let pending: ReturnType<typeof Promise.withResolvers<KernelProcessReading | null>> | undefined;
  lines.on("line", (line) => {
    const request = pending;
    pending = undefined;
    try {
      request?.resolve(JSON.parse(line));
    } catch (error) {
      request?.reject(error);
    }
  });
  let failure: Error | undefined;
  const fail = (error: Error) => {
    failure = error;
    pending?.reject(error);
  };
  observer.on("error", fail);
  observer.stdin.on("error", fail);
  observer.on("close", () => fail(new Error("Kernel memory observer exited")));
  const read = (pid: number) => {
    if (failure) return Promise.reject(failure);
    pending = Promise.withResolvers<KernelProcessReading | null>();
    observer.stdin.write(`${pid}\n`);
    return pending.promise;
  };
  let phase = "startup";
  let stopped = false;
  const identities = new Map<number, string>();
  const samples: {
    at: number;
    phase: string;
    total: number | null;
    count: number;
    rss: number | null;
    pss: number | null;
    heap: number | null;
    cycle: number;
  }[] = [];
  let cycle = 0;
  let measuredAt = 0;
  let measuredUntil = 0;
  const sample = async () => {
    const at = performance.now();
    const samplePhase = phase;
    const sampleCycle = cycle;
    const processes = await readProcessTable();
    // Validate remembered parents before expanding their branches; a rejected parent
    // cannot introduce unrelated descendants into the retained ownership set.
    const rootPids = roots();
    const { owned, priorReadings, reused, retired } = await ownedProcessTree(processes, rootPids, identities, read);
    const readings: { pid: number; reading: KernelProcessReading | null }[] = [];
    for (const pid of owned) {
      const reading = priorReadings.has(pid) ? priorReadings.get(pid)! : await read(pid);
      if (reading) identities.set(pid, reading.processStartId);
      readings.push({ pid, reading });
    }
    // A short-lived descendant can exit between enumeration and its kernel read.
    // Verify that exit with a fresh native snapshot; a live unreadable process,
    // missing root or reused PID still invalidates the complete sample.
    const unreadable = readings.filter(({ reading }) => reading === null);
    const unreadableStates = new Map(unreadable.map(({ pid }) => [pid, "absent"]));
    const liveAfterRead = unreadable.length
      ? new Set((await readProcessTable(unreadableStates)).map(([pid]) => pid!))
      : undefined;
    const exitedDuringSample = unreadable.filter(({ pid }) => !rootPids.includes(pid) && !liveAfterRead!.has(pid));
    const exitedPids = new Set(exitedDuringSample.map(({ pid }) => pid));
    retired.push(...retireGenerations(identities, exitedPids));
    const activeReadings = readings.filter(({ pid }) => !exitedPids.has(pid));
    // Keep original root generations pinned for the entire bounded capture.
    // A static root PID must never acquire an unrelated replacement on a later sample.
    const complete =
      reused.size === 0 &&
      rootPids.every((pid) => owned.has(pid) && (!liveAfterRead || liveAfterRead.has(pid))) &&
      activeReadings.length > 0 &&
      activeReadings.every(({ reading }) => reading?.[memoryField] != null);
    const total = complete ? activeReadings.reduce((sum, { reading }) => sum + reading![memoryField]!, 0) : null;
    const rss =
      complete && activeReadings.every(({ reading }) => reading?.residentBytes != null)
        ? activeReadings.reduce((sum, { reading }) => sum + reading!.residentBytes!, 0)
        : null;
    const { proportional, pss } = await proportionalMemory(activeReadings);
    const sample = {
      at,
      phase: samplePhase,
      total,
      count: activeReadings.length,
      rss,
      pss,
      heap: heap ? await heap() : null,
      cycle: sampleCycle,
    };
    if (failure) throw failure;
    samples.push(sample);
    appendFileSync(
      output,
      `${JSON.stringify({ ...sample, elapsedMs: performance.now() - at, rootPids, readings, proportional, retiredGenerations: retired, exitedDuringSamplePids: [...exitedPids], unreadableProcessStates: unreadable.map(({ pid }) => ({ pid, state: unreadableStates.get(pid) ?? "absent" })), reusedPids: [...reused] })}\n`,
    );
  };
  // Half-second spacing leaves room for enumeration and retains at least one sample per second.
  const running = (async () => {
    while (!stopped) {
      const start = performance.now();
      await sample();
      if (stopped) break;
      await new Promise((done) => setTimeout(done, Math.max(0, 500 - (performance.now() - start))));
    }
    // Closing during the inter-sample sleep must not discard the observation
    // that brackets the last interval. Never extrapolate the last reading.
    if (phase === "after" && (samples.at(-1)?.at ?? 0) < measuredUntil) await sample();
  })();
  // Keep a rejected sampling loop observed while the workload unwinds.
  void running.catch(() => {});
  return {
    phase: (value: string) => {
      if (value === "measure") measuredAt = performance.now();
      if (phase === "measure" && value !== phase) measuredUntil = performance.now();
      phase = value;
    },
    cycle: (value: number) => {
      cycle = value;
    },
    close: async () => {
      if (phase === "measure") measuredUntil = performance.now();
      stopped = true;
      // Bound the final read using the existing one-second sampling guard.
      const expired = Promise.withResolvers<never>();
      const deadline = setTimeout(() => {
        const error = new Error("Missing closing memory sample within the 1 Hz guard");
        fail(error);
        observer.kill("SIGKILL");
        expired.reject(error);
      }, 1_000);
      try {
        await Promise.race([running, expired.promise]);
      } finally {
        clearTimeout(deadline);
        lines.close();
        identities.clear();
        observer.stdin.end();
        if (observer.exitCode === null && observer.signalCode === null)
          await new Promise<void>((done) => observer.once("close", () => done()));
      }
      const measured = samples.filter((sample) => sample.phase === "measure");
      return {
        metric,
        ...memoryWindow(samples, measuredAt, measuredUntil),
        measuredSamples: measured.length,
        missingSamples: measured.filter((sample) => sample.total === null).length,
        startupPeakBytes: Math.max(
          0,
          ...samples.filter((sample) => sample.phase !== "measure").map((sample) => sample.total ?? 0),
        ),
        finalBytes: measured.at(-1)?.total,
        maximumProcessCount: Math.max(0, ...measured.map((sample) => sample.count)),
        heapPeakBytes: measured.some((sample) => sample.heap === null || !Number.isFinite(sample.heap))
          ? null
          : Math.max(...measured.map((sample) => sample.heap!)),
        cycles: [...new Set(measured.map((sample) => sample.cycle))].map((cycle) => ({
          cycle,
          retainedBytes: measured.findLast((sample) => sample.cycle === cycle)?.total,
        })),
      };
    },
  };
};
