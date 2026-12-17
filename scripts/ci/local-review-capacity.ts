import { statfsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";

const gib = 2 ** 30;

// PS-1190: 8 GiB retained after 84 assignments, plus temporary extension fixtures.
// Charge each workload to its own device, combining them on shared storage.
export const reviewCapacity = (directory: string, reportDirectory: string, fixtures: number, reportBytes: number) => {
  const volumes = new Map<number, { paths: string[]; workload: number; reserve: number }>();
  const add = (path: string, workload: number, reserve: number) => {
    const device = statSync(path).dev;
    const volume = volumes.get(device) ?? { paths: [], workload: 0, reserve: 0 };
    volume.paths.push(path);
    volume.workload += workload;
    volume.reserve = Math.max(volume.reserve, reserve);
    volumes.set(device, volume);
  };
  add(directory, 8 * gib, gib);
  add(tmpdir(), fixtures * 5 * gib, fixtures ? gib : 0);
  // Budget the first checkpoint only at startup. Keep room for its replacement
  // and growth (phase commands and cleanup records) throughout the run.
  const { bsize } = statfsSync(reportDirectory);
  const checkpoint = Math.ceil(reportBytes / bsize) * bsize;
  add(reportDirectory, checkpoint, 2 * checkpoint);
  return (starting: boolean) => {
    for (const { paths, workload, reserve } of volumes.values()) {
      const { bavail, bsize } = statfsSync(paths[0]!);
      const free = bavail * bsize;
      const required = reserve + (starting ? workload : 0);
      if (free < required)
        return `Insufficient disk space for ${paths.join(", ")}. ${free} bytes free, ${required} required. ${starting ? "No checks ran." : "Review stopped."} Free space and resume unfinished work. See the testing guide.`;
    }
  };
};
