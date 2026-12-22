import type { AssetReference, AssetTransfer } from "pst-api-contracts/extension-kernel";

/** Host IPC can stream a Blob without copying its entire body into the runtime process. */
export type AssetStagingSource = Pick<Blob, "size" | "type" | "stream"> & {
  slice(offset: number): Pick<Blob, "stream">;
};
export interface RecordAssetTransfers {
  begin(id: string, expected: AssetReference, signal?: AbortSignal): Promise<AssetTransfer>;
  get(id: string, signal?: AbortSignal): Promise<AssetTransfer | undefined>;
  append(id: string, offset: number, source: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<AssetTransfer>;
  complete(id: string, signal?: AbortSignal): Promise<Extract<AssetTransfer, { status: "complete" }>>;
  cancel(id: string): Promise<Exclude<AssetTransfer, { status: "staging" }> | undefined>;
  receive(
    id: string,
    expected: AssetReference,
    open: (offset: number, signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>,
    signal?: AbortSignal,
  ): Promise<AssetReference>;
  stage(
    id: string,
    source: AssetStagingSource,
    signal?: AbortSignal,
    assertWritable?: () => Promise<void>,
  ): Promise<AssetReference>;
  read(asset: AssetReference, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>>;
  verifyComplete(assets: AssetReference[], signal?: AbortSignal): Promise<void>;
}
