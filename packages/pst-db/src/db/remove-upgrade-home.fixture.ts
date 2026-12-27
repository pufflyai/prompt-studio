import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";

// ADR 0039. Windows can retain SQLite handles briefly after close. Use
// Node's asynchronous removal contract and propagate any persistent lock.
export const removeUpgradeHome = async (home: string) => {
  if (process.platform !== "win32") return rm(home, { recursive: true, force: true });
  Bun.gc(true);
  await promisify(execFile)("node", [
    "--input-type=module",
    "-e",
    'import { rm } from "node:fs/promises"; await rm(process.argv[1], { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });',
    "--",
    home,
  ]);
};
