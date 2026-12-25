import { createHash, randomUUID } from "node:crypto";
import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { workerData } from "node:worker_threads";

const digest = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);

declare const PSTDIO_BUILD_PREPARATION_DIGEST: string;

// Packaged hosts can distinguish a dashboard update from a bundler update.
// Unstamped executables still invalidate every prepared copy on replacement.
// A live host passes its original identity to workers across desktop updates.
const buildIdentity = () =>
  typeof PSTDIO_BUILD_PREPARATION_DIGEST === "string"
    ? PSTDIO_BUILD_PREPARATION_DIGEST
    : statSync(process.execPath).mtimeMs;

export const runtimeHostKey: string =
  workerData?.pstdioRuntimeHostKey ?? digest([Bun.version, Bun.revision, process.execPath, buildIdentity()].join("\0"));

// Cache cleanup never fails a load; a locked or vanished folder is left for a later pass.
const removeQuietly = (path: string) => {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    console.warn(`[pst-extensions] Could not remove runtime cache folder ${path}`, error);
  }
};

/**
 * Creates `runtimePackagePath` from a staging folder, so an interrupted or failed copy is never
 * reused after a restart. When another loader publishes first, its copy is used.
 */
export const publishRuntimePackage = (runtimePackagePath: string, write: (stagingPath: string) => void) => {
  if (existsSync(runtimePackagePath)) return;
  const stagingPath = join(dirname(runtimePackagePath), `staging-${process.pid}-${randomUUID()}`);
  try {
    write(stagingPath);
    renameSync(stagingPath, runtimePackagePath);
  } catch (error) {
    removeQuietly(stagingPath);
    if (!existsSync(runtimePackagePath)) throw error;
  }
};
