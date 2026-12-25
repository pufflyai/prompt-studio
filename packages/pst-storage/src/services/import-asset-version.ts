import { link, lstat } from "node:fs/promises";
import type { Asset } from "pst-sync-contracts";
import { assetBytePaths } from "../storage/asset-byte-paths";
import { createAssetBytesStorage } from "./asset-bytes";
import { ownedDirectory } from "./asset-directories";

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
