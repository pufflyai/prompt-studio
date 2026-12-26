import { createHash } from "node:crypto";
import { link, lstat } from "node:fs/promises";
import type { Asset } from "pst-sync-contracts";
import { assetBytePaths } from "../storage/asset-byte-paths";
import { AssetIntegrityError, createAssetBytesStorage } from "./asset-bytes";
import { hasOwnedDirectory, ownedDirectory } from "./asset-directories";

/** Add an immutable version under its new owner without disturbing the rollback copy. */
export const importAssetVersion = async (
  root: string,
  workbenchId: string,
  previous: string,
  next: string,
  asset: Asset,
) => {
  const owner = { workbenchId, extensionId: previous };
  const target = { workbenchId, extensionId: next };
  const bytes = createAssetBytesStorage(root);
  const from = assetBytePaths(root, owner);
  const to = assetBytePaths(root, target);
  await ownedDirectory(root, from.versions);
  const source = from.version(asset.sha256);
  const destination = to.version(asset.sha256);
  if (!(await lstat(source)).isFile()) throw new Error("Invalid source asset version");
  await bytes.verify(owner, asset);
  await ownedDirectory(root, to.versions, true);
  try {
    await link(source, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if (!(await lstat(destination)).isFile()) throw new Error("Invalid target asset version");
  await bytes.verify(target, asset);
};

const entry = (path: string) =>
  lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });

const transferFile = async (root: string, paths: ReturnType<typeof assetBytePaths>, operation: string) => {
  if (!(await hasOwnedDirectory(root, paths.transfers))) return;
  const path = paths.transfer(operation);
  const stat = await entry(path);
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1) throw new AssetIntegrityError();
  return Bun.file(path);
};

const digest = async (file: Blob) => {
  const hash = createHash("sha256");
  await file.stream().pipeTo(
    new WritableStream({
      write(chunk) {
        hash.update(chunk);
      },
    }),
  );
  return hash.digest("hex");
};

// A transfer row precedes the first byte. Only a published version is immutable.
// Copy a mutable prefix independently so a resumed upload cannot change rollback data.
export const importAssetTransfer = async (
  root: string,
  workbenchId: string,
  previous: string,
  next: string,
  asset: Asset,
  operation: string,
) => {
  const from = assetBytePaths(root, { workbenchId, extensionId: previous });
  if ((await hasOwnedDirectory(root, from.versions)) && (await entry(from.version(asset.sha256))))
    return importAssetVersion(root, workbenchId, previous, next, asset);

  const owner = { workbenchId, extensionId: next };
  const to = assetBytePaths(root, owner);
  const source = await transferFile(root, from, operation);
  const saved = await transferFile(root, to, operation);
  const offset = saved?.size ?? 0;
  if (offset > (source?.size ?? 0)) throw new AssetIntegrityError();
  if (!source?.size) return;
  if (source.size > asset.byteLength) throw new AssetIntegrityError();
  const expected = await digest(source);
  if (source.size === asset.byteLength && expected !== asset.sha256) throw new AssetIntegrityError();
  if (offset < source.size) {
    // An interrupted conversion can leave a shorter target. Verify it before appending.
    if (saved && (await digest(saved)) !== (await digest(source.slice(0, offset)))) throw new AssetIntegrityError();
    await ownedDirectory(root, to.transfers, true);
    await createAssetBytesStorage(root).append(owner, operation, offset, source.slice(offset).stream());
  }
  if ((await digest(Bun.file(to.transfer(operation)))) !== expected) throw new AssetIntegrityError();
};
