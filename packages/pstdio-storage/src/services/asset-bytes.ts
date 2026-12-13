import { createHash } from "node:crypto";
import { link, lstat, mkdir, open, opendir, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Asset } from "pstdio-sync-contracts";
import { type AssetBytesOwner, assetBytePaths, projectAssetByteRoot } from "../storage/asset-byte-paths";

const hasCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException).code === code;

const syncRemovedByteDirectory = async (path: string) => {
  if (process.platform === "win32") return;
  const directory = await open(dirname(path), "r").catch((error: unknown) => {
    if (!hasCode(error, "ENOENT")) throw error;
  });
  if (!directory) return;
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};

const locateBytes = async (file: string, previousFile?: string) => {
  try {
    return { file, stats: await stat(file) };
  } catch (error) {
    if (!previousFile || !hasCode(error, "ENOENT")) throw error;
    return { file: previousFile, stats: await stat(previousFile) };
  }
};

const hasOwnedDirectory = async (root: string, directory: string) => {
  const base = resolve(root);
  const local = relative(base, directory);
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local))
    throw new Error("Asset cleanup path is outside host storage.");
  let cursor = base;
  for (const component of local.split(sep).filter(Boolean)) {
    cursor = join(cursor, component);
    const stats = await lstat(cursor).catch((error: unknown) => {
      if (!hasCode(error, "ENOENT")) throw error;
    });
    if (!stats) return false;
    if (!stats.isDirectory()) throw new Error("Asset cleanup requires ordinary host-owned directories.");
  }
  return true;
};

type ReadPins = (hashes: string[]) => Promise<Set<string>>;

const purgeVersions = async (directory: string, retain: ReadPins) => {
  const stats = await lstat(directory).catch((error: unknown) => {
    if (!hasCode(error, "ENOENT")) throw error;
  });
  if (!stats) return;
  if (!stats.isDirectory()) throw new Error("Asset cleanup requires ordinary host-owned directories.");
  const remove = async (batch: Map<string, string>) => {
    const pinned = await retain([...batch.keys()]);
    for (const [hash, name] of batch) if (!pinned.has(hash)) await rm(join(directory, name), { force: true });
  };
  const batch = new Map<string, string>();
  for await (const entry of await opendir(directory)) {
    if (!entry.isFile()) continue;
    const hash = Buffer.from(entry.name, "base64url").toString("utf8");
    if (!/^[a-f0-9]{64}$/.test(hash) || Buffer.from(hash).toString("base64url") !== entry.name) continue;
    batch.set(hash, entry.name);
    if (batch.size === 100) {
      await remove(batch);
      batch.clear();
    }
  }
  if (batch.size) await remove(batch);
};

export class AssetIntegrityError extends Error {
  constructor() {
    super("Asset integrity mismatch");
    this.name = "AssetIntegrityError";
  }
}

const checkIntegrity = (byteLength: number, sha256: string, expected: Asset) => {
  if (byteLength !== expected.byteLength || sha256 !== expected.sha256) throw new AssetIntegrityError();
};

const verifiedStream = (file: string, expected: Asset, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const hash = createHash("sha256");
  let byteLength = 0;
  const source = Bun.file(file).stream();
  return source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        hash.update(chunk);
        byteLength += chunk.byteLength;
        controller.enqueue(chunk);
      },
      flush() {
        checkIntegrity(byteLength, hash.digest("hex"), expected);
      },
    }),
    { signal },
  );
};

const verifyFile = async (file: string, expected: Asset, signal?: AbortSignal) => {
  const reader = verifiedStream(file, expected, signal).getReader();
  try {
    while (!(await reader.read()).done) {
      // Consume verification one chunk at a time without retaining asset bytes.
    }
  } finally {
    reader.releaseLock();
  }
};

/** Local bytes only. The API owns transfer identities, metadata, and retention decisions. */
export const createAssetBytesStorage = (root: string, historicalExtensionId?: (id: string) => string) => {
  const historicalPaths = (owner: AssetBytesOwner) => {
    const extensionId = historicalExtensionId?.(owner.extensionId);
    if (extensionId && extensionId !== owner.extensionId) return assetBytePaths(root, { ...owner, extensionId });
  };

  const transferPath = async (owner: AssetBytesOwner, operationId: string) => {
    const file = assetBytePaths(root, owner).transfer(operationId);
    const previous = historicalPaths(owner)?.transfer(operationId);
    if (!previous) return file;
    try {
      return (await locateBytes(file, previous)).file;
    } catch (error) {
      if (hasCode(error, "ENOENT")) return file;
      throw error;
    }
  };

  const locateVersion = (owner: AssetBytesOwner, sha256: string) =>
    locateBytes(assetBytePaths(root, owner).version(sha256), historicalPaths(owner)?.version(sha256));

  const progress = async (owner: AssetBytesOwner, operationId: string) => {
    try {
      const file = assetBytePaths(root, owner).transfer(operationId);
      const previous = historicalPaths(owner)?.transfer(operationId);
      return (await locateBytes(file, previous)).stats.size;
    } catch (error) {
      if (hasCode(error, "ENOENT")) return 0;
      throw error;
    }
  };

  const append = async (
    owner: AssetBytesOwner,
    operationId: string,
    offset: number,
    data: ReadableStream<Uint8Array>,
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();
    const file = await transferPath(owner, operationId);
    await mkdir(dirname(file), { recursive: true });
    const handle = await open(file, "a+");
    const reader = data.getReader();
    const abort = () => {
      void reader.cancel(signal?.reason).catch(() => undefined);
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      signal?.throwIfAborted();
      const current = await handle.stat();
      if (current.size !== offset) throw new Error("Upload offset does not match stored bytes");
      // A crash can leave the transfer linked to its published immutable version.
      if (current.nlink > 1) throw new Error("Upload bytes are already published");
      let byteLength = offset;
      while (true) {
        signal?.throwIfAborted();
        const chunk = await reader.read();
        signal?.throwIfAborted();
        if (chunk.done) break;
        await handle.writeFile(chunk.value);
        byteLength += chunk.value.byteLength;
      }
      return byteLength;
    } finally {
      signal?.removeEventListener("abort", abort);
      reader.releaseLock();
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  };

  const publishFrom = async (
    transferOwner: AssetBytesOwner,
    operationId: string,
    owner: AssetBytesOwner,
    asset: Asset,
    signal?: AbortSignal,
  ) => {
    if (transferOwner.workbenchId !== owner.workbenchId) throw new Error("Asset publication must stay in one project");
    const transfer = await transferPath(transferOwner, operationId);
    const version = assetBytePaths(root, owner).version(asset.sha256);
    await verifyFile(transfer, asset, signal);
    await mkdir(dirname(version), { recursive: true });
    signal?.throwIfAborted();
    try {
      // link creates a complete version atomically and never replaces an existing one.
      await link(transfer, version);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      await verifyFile(version, asset, signal);
    }
    await rm(transfer);
    return asset;
  };
  const publish = (owner: AssetBytesOwner, operationId: string, asset: Asset, signal?: AbortSignal) =>
    publishFrom(owner, operationId, owner, asset, signal);

  const openVersion = async (owner: AssetBytesOwner, asset: Asset, signal?: AbortSignal) => {
    const { file, stats } = await locateVersion(owner, asset.sha256);
    if (stats.size !== asset.byteLength) throw new AssetIntegrityError();
    return verifiedStream(file, asset, signal);
  };

  const verify = async (owner: AssetBytesOwner, asset: Asset, signal?: AbortSignal) => {
    const { file } = await locateVersion(owner, asset.sha256);
    await verifyFile(file, asset, signal);
  };

  const removeTransfer = async (owner: AssetBytesOwner, operationId: string) => {
    await rm(assetBytePaths(root, owner).transfer(operationId), { force: true });
    const previous = historicalPaths(owner)?.transfer(operationId);
    if (previous) await rm(previous, { force: true });
  };

  const removeVersion = async (owner: AssetBytesOwner, asset: Asset, signal?: AbortSignal) => {
    const file = assetBytePaths(root, owner).version(asset.sha256);
    await verifyFile(file, asset, signal);
    signal?.throwIfAborted();
    await rm(file);
  };

  const removeOldFiles = async (paths: Array<string | undefined>, olderThan: number) => {
    let removed = false;
    for (const file of paths) {
      if (!file || !(await hasOwnedDirectory(root, dirname(file)))) continue;
      const stats = await lstat(file).catch((error: unknown) => {
        if (!hasCode(error, "ENOENT")) throw error;
      });
      // Keep newly published files and unrecognized filesystem objects.
      if (!stats?.isFile() || stats.mtimeMs > olderThan) continue;
      await rm(file);
      removed = true;
    }
    return removed;
  };

  const removeUnreachableVersion = (owner: AssetBytesOwner, sha256: string, olderThan: number) => {
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("Invalid asset hash");
    return removeOldFiles(
      [assetBytePaths(root, owner).version(sha256), historicalPaths(owner)?.version(sha256)],
      olderThan,
    );
  };

  const removeStaleTransfer = async (owner: AssetBytesOwner, operationId: string, asset: Asset, olderThan: number) => {
    const removed = await removeOldFiles(
      [assetBytePaths(root, owner).transfer(operationId), historicalPaths(owner)?.transfer(operationId)],
      olderThan,
    );
    if (!removed) return { removed, expire: false };
    const exists = await locateVersion(owner, asset.sha256).catch((error: unknown) => {
      if (!hasCode(error, "ENOENT")) throw error;
    });
    return { removed, expire: !exists };
  };

  const purgeOwner = async (owner: AssetBytesOwner, retain: ReadPins) => {
    for (const paths of [assetBytePaths(root, owner), historicalPaths(owner)]) {
      if (!paths || !(await hasOwnedDirectory(root, dirname(paths.versions)))) continue;
      await purgeVersions(paths.versions, retain);
      await rm(paths.transfers, { recursive: true, force: true });
    }
  };

  return {
    writeLocations: (owner: AssetBytesOwner, id: string, sha256: string) => {
      const current = assetBytePaths(root, owner);
      const legacy = historicalPaths(owner);
      return [current.transfer(id), current.version(sha256), ...(legacy ? [legacy.transfer(id)] : [])];
    },
    append,
    progress,
    publish,
    publishFrom,
    open: openVersion,
    verify,
    removeTransfer,
    removeVersion,
    purgeOwner,
    removeUnreachableVersion,
    removeStaleTransfer,
    removeInstructionArtifacts: async (owner: AssetBytesOwner, operationId: string, digest?: string) => {
      if (digest !== undefined && !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid asset hash");
      const current = assetBytePaths(root, owner);
      const paths = [current.transfer(operationId), historicalPaths(owner)?.transfer(operationId)];
      if (digest !== undefined) paths.push(current.version(digest));
      for (const path of paths) {
        if (!path || !(await hasOwnedDirectory(root, dirname(path)))) continue;
        await rm(path, { force: true });
        await syncRemovedByteDirectory(path);
      }
    },
    removeProject: (id: string) => rm(projectAssetByteRoot(root, id), { recursive: true, force: true }),
  };
};
