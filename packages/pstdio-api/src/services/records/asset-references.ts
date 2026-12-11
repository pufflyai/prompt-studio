import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference } from "pstdio-api-contracts/extension-kernel";

/** Referenced bytes must be complete before any record in the atomic group is admitted. */
export const assetsIn = (value: unknown) => {
  const found: AssetReference[] = [];
  const pending = [value];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if (!Array.isArray(node) && "$asset" in node) found.push(assetReferenceSchema.parse(node.$asset));
    pending.push(...Object.values(node));
  }
  return found;
};
