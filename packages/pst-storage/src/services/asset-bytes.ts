import { hasOwnedDirectory, removeOwnedDirectory } from "./asset-directories";
import { AssetIntegrityError } from "./asset-integrity";
import { readRange, removeRange } from "./asset-ranges";

export { AssetIntegrityError } from "./asset-integrity";

import { createHash } from "node:crypto";
import { link, lstat, mkdir, open, opendir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Asset } from "pst-sync-contracts";
import { type AssetBytesOwner, assetBytePaths, projectAssetByteRoot } from "../storage/asset-byte-paths";

const hasCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException).code === code;

const locateBytes = async (file: string, previousFile?: string) => {
  try {
    return { file, stats: await stat(file) };
  } catch (error) {
    if (!previousFile || !hasCode(error, "ENOENT")) throw error;
    return { file: previousFile, stats: await stat(previousFile) };
  }
};

const purgeVersions = async (directory: string) => {
  if (!(await hasOwnedDirectory(dirname(directory), directory))) return;
  for await (const entry of await opendir(directory)) {
    if (!entry.isFile()) continue;
    const hash = Buffer.from(entry.name, "base64url").toString("utf8");
    if (/^[a-f0-9]{64}$/.test(hash) && Buffer.from(hash).toString("base64url") === entry.name)
      await rm(join(directory, entry.name), { force: true });
  }
};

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
    const located = await locateVersion(owner, asset.sha256).catch((error: unknown) => {
      if (!hasCode(error, "ENOENT")) throw error;
    });
    if (!located) {
      const bytes = await readRange(root, owner, asset, signal);
      return new Blob([bytes]).stream().pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal });
    }
    const { file, stats } = located;
    if (stats.size !== asset.byteLength) throw new AssetIntegrityError();
    return verifiedStream(file, asset, signal);
  };

  const verify = async (owner: AssetBytesOwner, asset: Asset, signal?: AbortSignal) => {
    const located = await locateVersion(owner, asset.sha256).catch((error: unknown) => {
      if (!hasCode(error, "ENOENT")) throw error;
    });
    if (located) await verifyFile(located.file, asset, signal);
    else await readRange(root, owner, asset, signal);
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

  const removeUnreachableVersion = async (owner: AssetBytesOwner, sha256: string, olderThan: number) => {
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("Invalid asset hash");
    const removed = await removeOldFiles(
      [assetBytePaths(root, owner).version(sha256), historicalPaths(owner)?.version(sha256)],
      olderThan,
    );
    return (await removeRange(root, owner, sha256, olderThan)) || removed;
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
    if (exists) return { removed, expire: false };
    try {
      await readRange(root, owner, asset);
      return { removed, expire: false };
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
      return { removed, expire: true };
    }
  };

  const purgeOwner = async (owner: AssetBytesOwner) => {
    for (const paths of [assetBytePaths(root, owner), historicalPaths(owner)]) {
      if (!paths || !(await hasOwnedDirectory(root, dirname(paths.versions)))) continue;
      await purgeVersions(paths.versions);
      await rm(paths.ranges, { recursive: true, force: true });
      await rm(paths.transfers, { recursive: true, force: true });
    }
  };

  return {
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
    removeProject: (id: string) => removeOwnedDirectory(root, projectAssetByteRoot(root, id)),
  };
};
