import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference } from "pstdio-api-contracts/extension-kernel";
import type { RecordsAssetTransport } from "pstdio-records-sync";
import type { SpaceAssetsInput } from "../records/assets";

export interface SpaceAssetBinding {
  provider: RecordsAssetTransport;
  signal: AbortSignal;
}

/** A completion belongs to the binding that performed its work, including a captured local-only binding. */
export const prepareAssetBinding = async (
  input: SpaceAssetsInput,
  assets: AssetReference[],
  request: AbortSignal | undefined,
  operation: "upload" | "local",
) => {
  const expected = assets.map((asset) => assetReferenceSchema.parse(asset));
  const binding = await input.transport?.();
  const signals = [input.owner.signal, request, binding?.signal].filter((signal): signal is AbortSignal => !!signal);
  const signal = signals.length ? AbortSignal.any(signals) : undefined;
  signal?.throwIfAborted();
  if (binding) {
    if (operation === "upload") await binding.provider.ensureUploaded(input.owner.ownerId, expected, signal);
    else await binding.provider.ensureLocal(input.owner.ownerId, expected, signal);
  }
  const check = async () => {
    signal?.throwIfAborted();
    const current = await input.transport?.();
    if (current?.provider !== binding?.provider || current?.signal !== binding?.signal)
      throw new DOMException("Record asset binding changed", "AbortError");
    signal?.throwIfAborted();
  };
  return { signal, check };
};
