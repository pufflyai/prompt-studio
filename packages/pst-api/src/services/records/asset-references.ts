import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference, RecordEdit } from "pstdio-api-contracts/extension-kernel";
import { splitPath, unflatten } from "pstdio-records";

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

export const assetsInEdits = (edits: RecordEdit[]) => {
  const found = assetsIn(edits);
  for (const edit of edits) {
    if ("replace" in edit || "delete" in edit) continue;
    for (const pointer of [...Object.keys(edit.set ?? {}), ...(edit.unset ?? [])]) {
      const path = splitPath(pointer);
      const marker = path.indexOf("$asset");
      if (marker >= 0 && marker < path.length - 1)
        throw new Error("Asset identities are immutable; replace the complete $asset value");
    }
    found.push(...assetsIn(unflatten(edit.set ?? {})));
  }
  return found;
};
