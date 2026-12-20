import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Asset } from "pstdio-sync-contracts";
import { type AssetBytesOwner, assetBytePaths } from "../storage/asset-byte-paths";
import { resolveFileStoragePath } from "../storage/paths";
import { AssetIntegrityError, createAssetBytesStorage } from "./asset-bytes";
import { ownedDirectory } from "./asset-directories";

type FileInput = { id: string; storagePath: string; hash: string | null; byteLength: number; mediaType: string };

const copyText = async (source: string, temporary: string, expected: FileInput) => {
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await input.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== expected.byteLength) throw new AssetIntegrityError();
    const output = await open(temporary, "wx", 0o600);
    try {
      const buffer = Buffer.alloc(64 * 1024);
      const hash = createHash("sha256");
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let size = 0;
      for (;;) {
        const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        size += bytesRead;
        if (size > stat.size) throw new AssetIntegrityError();
        const chunk = buffer.subarray(0, bytesRead);
        decoder.decode(chunk, { stream: true });
        hash.update(chunk);
        await output.writeFile(chunk);
      }
      decoder.decode();
      const sha256 = hash.digest("hex");
      if (size !== stat.size || (expected.hash !== null && sha256 !== expected.hash)) throw new AssetIntegrityError();
      await output.sync();
      return { sha256, byteLength: size, mediaType: expected.mediaType };
    } finally {
      await output.close();
    }
  } finally {
    await input.close();
  }
};

// Called under the home upgrade lock. This transfer namespace is unreachable by
// extension operations. Retry replaces only its own interrupted temporary copy.
export const importTextFileAsset = async (root: string, owner: AssetBytesOwner, file: FileInput) => {
  const source = resolveFileStoragePath(root, owner.workbenchId, file.id);
  if (!file.id || resolve(source) !== resolve(file.storagePath))
    throw new Error("Unexpected project file storage path");
  await ownedDirectory(root, dirname(source));
  if (!(await lstat(source)).isFile()) throw new Error("Invalid import source file");
  const transfer = { ...owner, extensionId: JSON.stringify(["import-text", owner.extensionId]) };
  const operation = createHash("sha256").update(file.id).digest("hex");
  const temporary = assetBytePaths(root, transfer).transfer(operation);
  const versions = assetBytePaths(root, owner);
  await ownedDirectory(root, dirname(temporary), true);
  await ownedDirectory(root, versions.versions, true);
  await rm(temporary, { force: true });
  try {
    const asset = await copyText(source, temporary, file);
    const existing = await lstat(versions.version(asset.sha256)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (existing && !existing.isFile()) throw new Error("Invalid imported asset path");
    return await createAssetBytesStorage(root).publishFrom(transfer, operation, owner, asset);
  } finally {
    await rm(temporary, { force: true });
  }
};

// Publish a received chunk only under the verified private owner. Resume
// rechecks an existing version before accepting its content address.
export const importAssetChunk = async (
  root: string,
  owner: AssetBytesOwner,
  asset: Asset,
  data: Buffer<ArrayBuffer>,
) => {
  if (asset.byteLength !== data.length || createHash("sha256").update(data).digest("hex") !== asset.sha256)
    throw new AssetIntegrityError();
  const bytes = createAssetBytesStorage(root);
  const transfer = { ...owner, extensionId: JSON.stringify(["import-log", owner.extensionId]) };
  const versions = assetBytePaths(root, owner);
  await ownedDirectory(root, versions.versions, true);
  const existing = await lstat(versions.version(asset.sha256)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) {
    if (!existing.isFile()) throw new Error("Invalid imported asset path");
    await bytes.verify(owner, asset);
    return;
  }
  await ownedDirectory(root, assetBytePaths(root, transfer).transfers, true);
  await bytes.removeTransfer(transfer, asset.sha256);
  try {
    await bytes.append(transfer, asset.sha256, 0, new Blob([data]).stream());
    await bytes.publishFrom(transfer, asset.sha256, owner, asset);
  } finally {
    await bytes.removeTransfer(transfer, asset.sha256);
  }
};
