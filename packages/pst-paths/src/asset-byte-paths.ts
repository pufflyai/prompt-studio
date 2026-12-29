import { join } from "node:path";

export type AssetBytesOwner = { workbenchId: string; extensionId: string };

const segment = (value: string) => Buffer.from(value).toString("base64url");

export const projectAssetByteRoot = (root: string, id: string) => join(root, "asset-bytes", segment(id));

export const assetBytePaths = (root: string, owner: AssetBytesOwner) => {
  const directory = join(projectAssetByteRoot(root, owner.workbenchId), segment(owner.extensionId));
  return {
    transfers: join(directory, "transfers"),
    versions: join(directory, "versions"),
    transfer: (operationId: string) => join(directory, "transfers", segment(operationId)),
    version: (sha256: string) => join(directory, "versions", segment(sha256)),
  };
};
