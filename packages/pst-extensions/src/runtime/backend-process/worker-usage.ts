import { setTimeout as sleep } from "node:timers/promises";
import { createProcessSampler, type ProcessReading } from "pst-diagnostics/process-sampler";

// Charge only CPU time above the allowance. Idle time restores burst capacity but cannot bank extra.
export const createCpuBudget = (fraction: number, burstMs: number) => {
  let previous: { at: number; cpu: number } | undefined;
  let excess = 0;
  return (at: number, cpu: number) => {
    if (previous) excess = Math.max(0, excess + cpu - previous.cpu - (at - previous.at) * fraction);
    previous = { at, cpu };
    return excess > burstMs;
  };
};

export const observeWorkerUsage = async (
  pid: number,
  interval: number,
  signal: AbortSignal,
  inspect: (reading: ProcessReading) => void,
) => {
  const wait = () => sleep(interval, undefined, { signal, ref: false });
  // Definition-only workers usually exit before the first sample.
  await wait();
  const sampler = await createProcessSampler();
  let identity: string | undefined;
  try {
    while (!signal.aborted) {
      const reading = await sampler.read(pid);
      if (signal.aborted) return;
      if (reading) {
        identity ??= reading.processStartId;
        if (reading.processStartId !== identity) return;
        inspect(reading);
      }
      await wait();
    }
  } finally {
    // A pending Linux procfs read can still need the native clock functions.
    sampler.close();
  }
};
