import { type AssetOwner, type AssetReference, assetOwnerSchema } from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { createAssetBytesStorage } from "pstdio-storage";
import type { createProjectWork } from "../project-work";
import type { RecordsService } from "../records/types";
import type { AssetStagingSource, RecordAssetTransfers } from "./asset-types";

/** Host HTTP/IPC capability. Transfer metadata belongs to the same Records space as its final references. */
export const createRecordAssetTransferService = (input: {
  records: RecordsService;
  storageRoot: string;
  projectWork?: ReturnType<typeof createProjectWork>;
}) => {
  const port = (owner: AssetOwner, signal?: AbortSignal) => {
    assetOwnerSchema.parse(owner);
    return input.records.forAssetTransfers({
      projectId: owner.workbenchId,
      ownerId: canonicalExtensionId(owner.extensionId),
      signal,
    });
  };
  const run = async <T>(
    owner: AssetOwner,
    signal: AbortSignal | undefined,
    action: (transfers: RecordAssetTransfers, active?: AbortSignal) => Promise<T>,
  ) =>
    input.projectWork
      ? input.projectWork.run(owner.workbenchId, (active) => action(port(owner, active), active), signal, {
          cancelOnFreeze: true,
        })
      : action(port(owner, signal), signal);
  return {
    removeProjectBytes: createAssetBytesStorage(input.storageRoot).removeProject,
    begin: (owner: AssetOwner, id: string, expected: AssetReference, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.begin(id, expected, active)),
    get: (owner: AssetOwner, id: string, signal?: AbortSignal) =>
      run(owner, signal, async (transfers, active) => (await transfers.get(id, active)) ?? null),
    append: (owner: AssetOwner, id: string, offset: number, source: ReadableStream<Uint8Array>, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.append(id, offset, source, active)).catch(async (error) => {
        if (!source.locked) await source.cancel(error).catch(() => {});
        throw error;
      }),
    complete: (owner: AssetOwner, id: string, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.complete(id, active)),
    cancel: async (owner: AssetOwner, id: string) => (await port(owner).cancel(id)) ?? null,
    receive: (
      owner: AssetOwner,
      id: string,
      expected: AssetReference,
      open: Parameters<RecordAssetTransfers["receive"]>[2],
      signal?: AbortSignal,
    ) => run(owner, signal, (transfers, active) => transfers.receive(id, expected, open, active)),
    stage: (owner: AssetOwner, id: string, source: AssetStagingSource, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.stage(id, source, active)),
    read: (owner: AssetOwner, asset: AssetReference, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.read(asset, active)),
    verifyComplete: (owner: AssetOwner, assets: AssetReference[], signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.verifyComplete(assets, active)),
  };
};
