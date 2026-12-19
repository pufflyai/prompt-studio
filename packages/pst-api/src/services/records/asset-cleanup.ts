import type { Store } from "pstdio-records";
import { pruneRecordAssetMetadata } from "pstdio-records-sync";
import { removeRecordCipherCache, removeRecordRawTransfers } from "../record-storage/raw-assets";
import type { RecordsSpace } from "./types";

/** Local-only maintenance, after provider, admitted operations and owned streams have drained. */
export const cleanRecordSpaceAssets = (input: {
  store: Store;
  storageRoot: string;
  projectId: string;
  space?: RecordsSpace;
}) =>
  pruneRecordAssetMetadata(input.store, async (cleanup) => {
    const owner = { projectId: input.projectId, space: input.space, ownerId: cleanup.ownerId };
    await removeRecordCipherCache({ storageRoot: input.storageRoot, owner, assets: cleanup.assets });
    await removeRecordRawTransfers({ storageRoot: input.storageRoot, owner, transfers: cleanup.transfers });
  });
