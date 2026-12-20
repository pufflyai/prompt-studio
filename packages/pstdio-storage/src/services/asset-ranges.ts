import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, open, readdir, rm, rmdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Asset } from "pstdio-sync-contracts";
import { type AssetBytesOwner, assetBytePaths } from "../storage/asset-byte-paths";
import { resolveFileStoragePath } from "../storage/paths";
import { hasOwnedDirectory, ownedDirectory } from "./asset-directories";
import { AssetIntegrityError } from "./asset-integrity";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const readBytes = async (handle: Awaited<ReturnType<typeof open>>, offset: number, length: number) => {
  const buffer = Buffer.alloc(length);
  let pos = 0;
  while (pos < length) {
    const { bytesRead } = await handle.read(buffer, pos, length - pos, offset + pos);
    if (!bytesRead) throw new AssetIntegrityError();
    pos += bytesRead;
  }
  return buffer;
};

const locate = async (root: string, dir: string) => {
  if (!(await hasOwnedDirectory(root, dir))) return;
  const entries = await readdir(dir, { withFileTypes: true });
  if (!entries.length) return;
  const [entry] = entries;
  if (
    entries.length !== 1 ||
    !entry?.isFile() ||
    !/^\d+$/.test(entry.name) ||
    !Number.isSafeInteger(Number(entry.name))
  )
    throw new AssetIntegrityError();
  return { offset: Number(entry.name), file: join(dir, entry.name) };
};

export const readRange = async (root: string, owner: AssetBytesOwner, asset: Asset, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const location = await locate(root, assetBytePaths(root, owner).range(asset.sha256));
  if (!location) throw Object.assign(new Error("Missing asset version"), { code: "ENOENT" });
  if (asset.byteLength > 1024 * 1024 || !Number.isSafeInteger(asset.byteLength) || asset.byteLength <= 0)
    throw new AssetIntegrityError();
  const handle = await open(location.file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || location.offset + asset.byteLength > stat.size) throw new AssetIntegrityError();
    const bytes = await readBytes(handle, location.offset, asset.byteLength);
    if (digest(bytes) !== asset.sha256) throw new AssetIntegrityError();
    signal?.throwIfAborted();
    return bytes;
  } finally {
    await handle.close();
  }
};

export const removeRange = async (root: string, owner: AssetBytesOwner, hash: string, olderThan: number) => {
  const dir = assetBytePaths(root, owner).range(hash);
  const location = await locate(root, dir);
  if (!location || (await lstat(dir)).mtimeMs > olderThan) return false;
  await rm(location.file);
  await rmdir(dir);
  return true;
};

// Each digest directory pins an immutable file with its offset as the link name.
// No original pathname is stored or trusted during later reads. Duplicate ranges share one link.
export const importFileRanges = async (
  root: string,
  owner: AssetBytesOwner,
  file: {
    id: string;
    storagePath: string;
    sha256: string;
    byteLength: number;
    mediaType: string;
  },
  chunkBytes: number,
) => {
  const source = resolveFileStoragePath(root, owner.workbenchId, file.id);
  if (!file.id || resolve(source) !== resolve(file.storagePath))
    throw new Error("Unexpected project file storage path");
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1 || chunkBytes > 1024 * 1024)
    throw new Error("Invalid transcript chunk size");
  await ownedDirectory(root, dirname(source));
  if (!(await lstat(source)).isFile()) throw new AssetIntegrityError();
  const handle = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== file.byteLength || !Number.isSafeInteger(stat.size))
      throw new AssetIntegrityError();
    const hash = createHash("sha256");
    const chunks: { $asset: Asset }[] = [];
    for (let offset = 0; offset < stat.size; offset += chunkBytes) {
      const bytes = await readBytes(handle, offset, Math.min(chunkBytes, stat.size - offset));
      hash.update(bytes);
      chunks.push({ $asset: { sha256: digest(bytes), byteLength: bytes.length, mediaType: file.mediaType } });
    }
    if (hash.digest("hex") !== file.sha256 || (await handle.stat()).size !== stat.size) throw new AssetIntegrityError();
    for (const [index, { $asset }] of chunks.entries()) {
      const dir = assetBytePaths(root, owner).range($asset.sha256);
      await ownedDirectory(root, dir, true);
      if (!(await locate(root, dir))) {
        const pinned = join(dir, String(index * chunkBytes));
        await link(source, pinned);
        const current = await lstat(pinned);
        if (current.ino !== stat.ino || current.dev !== stat.dev || !current.isFile()) throw new AssetIntegrityError();
      }
      await readRange(root, owner, $asset);
    }
    return { sha256: file.sha256, byteLength: file.byteLength, chunks };
  } finally {
    await handle.close();
  }
};
