import type { AssetByteDomain } from "pstdio-records";
import { requestHash } from "../records/identity";
import type { RecordsOwner } from "../records/types";

export const recordAssetByteOwner = ({ ownerId, projectId, space }: RecordsOwner) => {
  let extensionId = ownerId;
  if (space?.type === "private") extensionId = `private:${requestHash([ownerId, space.userId])}`;
  if (space?.type === "local-unclaimed") extensionId = JSON.stringify(["records-local-unclaimed", ownerId]);
  return { workbenchId: projectId, extensionId };
};

/** '[' is outside the canonical public owner grammar; caller operation strings cannot select this owner. */
export const internalAssetByteOwner = (owner: RecordsOwner, domain: AssetByteDomain = "original") => ({
  workbenchId: owner.projectId,
  extensionId: JSON.stringify([
    "records-internal",
    domain === "cipher" ? "cipher-cache-transfer" : "cipher-transfer",
    requestHash(recordAssetByteOwner(owner)),
  ]),
});

export const cipherAssetByteOwner = (owner: RecordsOwner) => ({
  workbenchId: owner.projectId,
  extensionId: JSON.stringify(["records-internal", "cipher-cache", requestHash(recordAssetByteOwner(owner))]),
});

export const missingAssetBytes = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Only the verified immutable-byte lookup produces this; metadata and permission failures propagate. */
export class MissingRecordAssetBytes extends Error {
  constructor(cause: unknown) {
    super("Record asset bytes are missing", { cause });
  }
}
