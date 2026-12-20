import { type AssetOwner, type AssetReference, assetOwnerSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { createAssetBytesStorage } from "pst-storage";
import { createProjectWork } from "../project-work";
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
  const assetWork = createProjectWork();
  const run = async <T>(
    owner: AssetOwner,
    signal: AbortSignal | undefined,
    action: (transfers: RecordAssetTransfers, active: AbortSignal) => Promise<T>,
  ) => {
    const start = (active: AbortSignal) => action(port(owner, active), active);
    const options = { cancelOnFreeze: true };
    return assetWork.run(
      owner.workbenchId,
      (active) =>
        input.projectWork ? input.projectWork.run(owner.workbenchId, start, active, options) : start(active),
      signal,
      options,
    );
  };
  return {
    async withProjectRemoval<Result>(id: string, remove: () => Promise<Result>) {
      assetWork.assertAvailable(id);
      assetWork.freeze(id);
      try {
        await assetWork.drain(id);
        return await remove();
      } finally {
        assetWork.release(id);
      }
    },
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
    cancel: (owner: AssetOwner, id: string) =>
      run(owner, undefined, async (transfers) => (await transfers.cancel(id)) ?? null),
    receive: (
      owner: AssetOwner,
      id: string,
      expected: AssetReference,
      open: Parameters<RecordAssetTransfers["receive"]>[2],
      signal?: AbortSignal,
    ) => run(owner, signal, (transfers, active) => transfers.receive(id, expected, open, active)),
    stage: (
      owner: AssetOwner,
      id: string,
      source: AssetStagingSource,
      signal?: AbortSignal,
      assertWritable?: () => Promise<void>,
    ) => run(owner, signal, (transfers, active) => transfers.stage(id, source, active, assertWritable)),
    read: (owner: AssetOwner, asset: AssetReference, signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.read(asset, active)),
    verifyComplete: (owner: AssetOwner, assets: AssetReference[], signal?: AbortSignal) =>
      run(owner, signal, (transfers, active) => transfers.verifyComplete(assets, active)),
  };
};
