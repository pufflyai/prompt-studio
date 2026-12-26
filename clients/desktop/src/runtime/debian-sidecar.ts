import { type BigIntStats, lstatSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";

export const debianResources = "/usr/lib/prompt-studio/resources";
export const debianState = "/var/lib/prompt-studio";
export const debianReceipt = join(debianState, "sidecar.verified");

const disk = {
  inspect: (path: string) => lstatSync(path, { bigint: true }),
  read: (path: string) => readFileSync(path, "utf8"),
};

const protectedEntry = (stat: BigIntStats) => stat.uid === 0n && (stat.mode & 0o022n) === 0n;

// Match GNU stat's %.9Y and %.9Z without coercing nanoseconds to floating point.
const stamp = (value: bigint) => `${value / 1_000_000_000n}.${String(value % 1_000_000_000n).padStart(9, "0")}`;
const identity = (stat: BigIntStats) =>
  [stat.dev, stat.ino, stat.size, stamp(stat.mtimeNs), stamp(stat.ctimeNs)].join(":");

// Only dpkg owns this receipt. Any uncertainty falls back to checking the full artifact.
export const matchesDebianInstallation = (binaryChecksum: string, manifestChecksum: string, files = disk) => {
  const bin = join(debianResources, "bin");
  try {
    for (const directory of [bin, debianState]) {
      let path = directory;
      for (;;) {
        const stat = files.inspect(path);
        if (!stat.isDirectory() || !protectedEntry(stat)) return false;
        if (path === "/") break;
        path = dirname(path);
      }
    }
    const binary = files.inspect(join(bin, "pstdio"));
    const manifest = files.inspect(join(bin, "pstdio.manifest.json"));
    const receipt = files.inspect(debianReceipt);
    if (![binary, manifest, receipt].every((stat) => stat.isFile() && protectedEntry(stat))) return false;
    const expected = [
      `${binaryChecksum}  pstdio`,
      `${manifestChecksum}  pstdio.manifest.json`,
      identity(binary),
      identity(manifest),
      "",
    ].join("\n");
    return receipt.size === BigInt(expected.length) && files.read(debianReceipt) === expected;
  } catch {
    return false;
  }
};
