import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withFileMutationLockAsync } from "pstdio-paths";
import { type PreparedExtensionRevision, preparedCacheRoot } from "./prepared-revision";

export { preparationHostIdentity, preparedCacheRoot, revisionDigest, revisionId } from "./prepared-revision";

export {
  initializePublishedWebviewRevision,
  readPublishedWebview,
  readPublishedWebviewRevision,
  recordPublishedWebviewRevision,
} from "./published-webview-revision";

const leaseId = `${process.pid}-${crypto.randomUUID()}.json`;
const leases = new Map<string, { revisions: Set<string>; webviews: Set<string> }>();
const locked = (work: (root: string) => undefined, signal?: AbortSignal) => {
  const root = preparedCacheRoot();
  return withFileMutationLockAsync(join(root, "maintenance"), () => work(root), signal);
};
const recordLease = (root: string, revisionId: string | undefined, webviewIds: string[]) => {
  const current = leases.get(root) ?? { revisions: new Set<string>(), webviews: new Set<string>() };
  if (revisionId) current.revisions.add(revisionId);
  for (const id of webviewIds) current.webviews.add(id);
  leases.set(root, current);
  const directory = join(root, "leases");
  mkdirSync(directory, { recursive: true });
  const target = join(directory, leaseId);
  const temporary = `${target}.tmp`;
  writeFileSync(
    temporary,
    JSON.stringify({ pid: process.pid, revisions: [...current.revisions], webviews: [...current.webviews] }),
  );
  renameSync(temporary, target);
};

// Recheck under the maintenance lock. Failed or cancelled builds must not pin incomplete files.
export const retainPreparedWebviews = (completeIds: () => string[], signal: AbortSignal) =>
  locked((root) => {
    const ids = completeIds();
    if (ids.length) recordLease(root, undefined, ids);
  }, signal);

export class PreparedEntryUnavailableError extends Error {}

export const retainPreparedArtifacts = (
  revisionId?: string,
  webviewIds: string[] = [],
  entryPath?: string,
  signal?: AbortSignal,
) =>
  locked((root) => {
    // Maintenance ahead of this lease may have removed a previously warm entry.
    if (entryPath && !existsSync(entryPath))
      throw new PreparedEntryUnavailableError("Prepared extension entry is no longer available.");
    recordLease(root, revisionId, webviewIds);
  }, signal);
export const retainPreparedRevision = (revision: PreparedExtensionRevision, signal?: AbortSignal) =>
  retainPreparedArtifacts(
    revision.id,
    Object.values(revision.webviews ?? {}).map((view) => view.id),
    revision.entryPath,
    signal,
  );

const records = (directory: string) => {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => join(directory, name));
};
const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
};
const collectRoots = (cache: string) => {
  const revisions = new Set<string>();
  const webviews = new Set<string>();
  for (const path of records(join(cache, "accepted"))) {
    try {
      const descriptor: PreparedExtensionRevision = JSON.parse(readFileSync(path, "utf8"));
      revisions.add(descriptor.id);
      for (const view of Object.values(descriptor.webviews ?? {})) webviews.add(view.id);
    } catch {}
  }
  for (const path of records(join(cache, "leases"))) {
    try {
      const lease: { pid: number; revisions: string[]; webviews: string[] } = JSON.parse(readFileSync(path, "utf8"));
      if (!isProcessAlive(lease.pid)) {
        rmSync(path, { force: true });
        continue;
      }
      for (const id of lease.revisions) revisions.add(id);
      for (const id of lease.webviews) webviews.add(id);
    } catch {}
  }
  return { revisions, webviews };
};
// A process lease outlives catalog replacement: callbacks and running harnesses can still
// read their original files. PID reuse conservatively retains files rather than deleting live data.
export const maintainPreparedCache = async (now = Date.now()) => {
  const garbage: string[] = [];
  await locked((cache) => {
    const garbageRoot = join(cache, "garbage");
    if (existsSync(garbageRoot)) {
      for (const name of readdirSync(garbageRoot)) garbage.push(join(garbageRoot, name));
    }
    const roots = collectRoots(cache);
    for (const [directory, retained] of [
      [join(cache, "revisions"), roots.revisions],
      [join(cache, "..", "prepared-webviews"), roots.webviews],
    ] as const) {
      if (!existsSync(directory)) continue;
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (!retained.has(name) && now - statSync(path).mtimeMs > 60 * 60 * 1000) {
          const quarantine = join(cache, "garbage", crypto.randomUUID());
          mkdirSync(join(cache, "garbage"), { recursive: true });
          renameSync(path, quarantine);
          garbage.push(quarantine);
        }
      }
    }
  });
  for (const path of garbage) rmSync(path, { recursive: true, force: true });
};
