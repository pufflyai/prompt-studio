import { readFile } from "node:fs/promises";

// PSS apportions shared pages between mappings. A sandbox can deny access
// to smaps_rollup even when the kernel exposes RSS in /proc/<pid>/status.
const linuxProportionalBytes = async (pid: number, processStartId: string) => {
  try {
    const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    // Match field 22 to the generation already sampled by the sidecar.
    if (stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] !== processStartId) return null;
    const match = /^Pss:\s+(\d+) kB$/m.exec(rollup);
    return match ? Number(match[1]) * 1024 : null;
  } catch (error) {
    if (["ENOENT", "ESRCH", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
};

export const proportionalMemory = async (readings: { pid: number; reading: { processStartId: string } | null }[]) => {
  if (process.platform !== "linux" || !readings.length) return { pss: null };
  const proportional = await Promise.all(
    readings.map(async ({ pid, reading }) => ({
      pid,
      bytes: reading ? await linuxProportionalBytes(pid, reading.processStartId) : null,
    })),
  );
  const pss = proportional.every(({ bytes }) => bytes !== null)
    ? proportional.reduce((sum, { bytes }) => sum + bytes!, 0)
    : null;
  return { proportional, pss };
};
