import { lstat, mkdir, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { AssetOwner, AssetReference } from "pst-api-contracts";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import {
  type ArtifactMountWriteObserver,
  type ArtifactParentWrite,
  createSafeFileRoot,
  filesystemIdentity,
  observeArtifactParentWrite,
} from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import type { createAssetTransferService } from "../asset-transfer-service";
import { blobHash } from "./file-state";
import { isLocalOnlyName } from "./file-tree";

export interface FileIdentity {
  kind: "file" | "directory" | null;
  hash: string | null;
}
export const sameFile = (a: FileIdentity, b: FileIdentity) => a.kind === b.kind && a.hash === b.hash;
export const absentFile: FileIdentity = { kind: null, hash: null };

const placeDirectory = async (
  operationPath: string,
  reportedPath: string,
  createdDirectories?: Map<string, string>,
  observeParent?: () => ArtifactParentWrite,
) => {
  const created = await mkdir(operationPath, { recursive: true });
  const parentWrite = observeParent?.();
  if (created && createdDirectories) {
    const stats = await stat(operationPath, { bigint: true }).catch(() => undefined);
    if (stats?.isDirectory()) createdDirectories.set(reportedPath, filesystemIdentity(stats));
  }
  return parentWrite;
};

const placeFile = async (path: string, temporary?: string, observeParent?: () => ArtifactParentWrite) => {
  if (temporary) await rename(temporary, path);
  return observeParent?.();
};

export const createFileProjectionIO = (input: {
  root: string;
  packageRoot: string;
  roots: string[];
  owner: AssetOwner;
  assets: Pick<ReturnType<typeof createAssetTransferService>, "read">;
  signal?: AbortSignal;
  beforeWrite?: () => Promise<unknown>;
  onWrite?: ArtifactMountWriteObserver;
}) => {
  const safe = createSafeFileRoot(input.root);
  const boundaries = input.roots
    .slice()
    .sort((a, b) => a.length - b.length)
    .map((path) => ({ path, safe: createSafeFileRoot(join(input.root, path)) }));
  const boundary = (path: string) => {
    const root = boundaries.find((root) => path === root.path || path.startsWith(`${root.path}/`));
    return root ? { safe: root.safe, path: path.slice(root.path.length + 1) } : { safe, path };
  };
  const scratch = createSafeFileRoot(input.packageRoot);
  const source = async (path: string) => {
    try {
      const target = boundary(path);
      const resolved = await target.safe.tryResolveExisting(target.path);
      if (!resolved) return null;
      const info = await stat(resolved.operationPath);
      if (info.isDirectory()) return { kind: "directory" as const, hash: null, file: null };
      if (!info.isFile()) return null;
      const file = Bun.file(resolved.operationPath);
      return { kind: "file" as const, file, hash: await blobHash(file) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOTDIR") return null;
      throw error;
    }
  };
  const unchanged = async (path: string, expected: FileIdentity) =>
    sameFile((await source(path)) ?? absentFile, expected);
  // Named by time and the folder's own name, kept short so Git still opens it under the Windows path limit.
  // The log records the full path; the random suffix keeps two moves in one millisecond apart.
  const keepGitFolder = async (path: string, mountPath: string) => {
    const folder = Array.from(mountPath.split("/").at(-1) ?? "")
      .slice(0, 30)
      .join("");
    const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${folder}-${crypto.randomUUID().slice(0, 8)}`;
    const kept = await scratch.resolveForWrite(`.publishers/pstdio-shared-files/kept/${name}`);
    await mkdir(dirname(kept.operationPath), { recursive: true });
    await rename(path, kept.operationPath);
    apiLogger.warn(
      { event: "shared-files.git-folder-kept", path: mountPath, keptAt: kept.operationPath },
      "A deleted synced folder held a .git folder; it was kept on this device",
    );
    return true;
  };
  // Local-only entries never sync, so nothing else would ever remove them and the folder could not go.
  // They go only when nothing else remains. Git history may exist only on this device, so a `.git` is
  // never deleted: its folder moves to a local folder that never syncs, after the rebuildable entries go.
  // Returns true when the folder was moved aside for its `.git`.
  const clearLocalOnly = async (path: string, mountPath: string) => {
    const names = await readdir(path);
    if (names.length === 0 || !names.every(isLocalOnlyName)) return false;
    const git = names.filter((name) => name.toLowerCase() === ".git");
    for (const name of names) if (!git.includes(name)) await rm(join(path, name), { recursive: true, force: true });
    return git.length > 0 && keepGitFolder(path, mountPath);
  };
  const removeFolder = async (path: string, mountPath: string) => {
    if ((await lstat(path)).isDirectory() && (await clearLocalOnly(path, mountPath))) return true;
    try {
      await rmdir(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOTEMPTY") return false;
      throw error;
    }
  };
  const clearOldKind = async (
    path: string,
    target: FileIdentity,
    expected: FileIdentity,
    parentWrites: ArtifactParentWrite[],
  ) => {
    const scoped = boundary(path);
    const existing = await scoped.safe.tryResolveExisting(scoped.path);
    if (!existing || !expected.kind || target.kind === expected.kind) return true;
    const removal = expected.kind === "file" ? await safe.resolveExisting(path) : existing;
    const parentWrite = input.onWrite && observeArtifactParentWrite(join(input.root, path));
    if (expected.kind === "file") {
      await rm(removal.operationPath, { recursive: true, force: true });
    } else if (!(await removeFolder(removal.operationPath, path))) return false;
    if (parentWrite) parentWrites.push(parentWrite());
    return true;
  };
  const place = async (
    path: string,
    target: FileIdentity,
    temporary: string | undefined,
    parentWrites: ArtifactParentWrite[],
  ) => {
    const scoped = boundary(path);
    const requestedPath = join(input.root, path);
    if (!target.kind) {
      input.onWrite?.(requestedPath, undefined, parentWrites);
      return;
    }
    const createdDirectories = input.onWrite ? new Map<string, string>() : undefined;
    const destination = await scoped.safe.resolveForWrite(
      scoped.path,
      createdDirectories &&
        ((folder, identity, directoryParentWrite) => {
          createdDirectories.set(folder, identity);
          parentWrites.push(directoryParentWrite);
        }),
    );
    const changedPath = join(requestedPath, relative(destination.operationPath, destination.realPath));
    const observedParent = input.onWrite && observeArtifactParentWrite(changedPath);
    const finalParent =
      target.kind === "directory"
        ? await placeDirectory(destination.operationPath, changedPath, createdDirectories, observedParent)
        : await placeFile(destination.realPath, temporary, observedParent);
    if (finalParent) parentWrites.push(finalParent);
    input.onWrite?.(changedPath, createdDirectories, parentWrites);
  };
  const install = async (
    path: string,
    target: FileIdentity,
    asset: AssetReference | null | undefined,
    expected: FileIdentity,
    content?: Blob,
  ) => {
    await input.beforeWrite?.();
    const temporary =
      asset || content ? await scratch.resolveForWrite(`.publishers/pstdio-shared-files/${crypto.randomUUID()}`) : null;
    try {
      if (temporary && (asset || content))
        await Bun.write(
          temporary.operationPath,
          content ? new Response(content) : new Response(await input.assets.read(input.owner, asset!, input.signal)),
        );
      // A download must not overwrite an editor save made while the transfer was in flight.
      await input.beforeWrite?.();
      if (!(await unchanged(path, expected))) return false;
      const parentWrites: ArtifactParentWrite[] = [];
      if (!(await clearOldKind(path, target, expected, parentWrites))) return false;
      await place(path, target, temporary?.operationPath, parentWrites);
      return true;
    } finally {
      if (temporary) await rm(temporary.operationPath, { force: true });
    }
  };
  const previousOwner = historicalExtensionId(input.owner.extensionId);
  const identityRoot =
    previousOwner === input.owner.extensionId ? input.root : join(dirname(input.root), previousOwner);
  return { source, install, projectionKey: (path: string) => JSON.stringify(["artifact-file", identityRoot, path]) };
};
