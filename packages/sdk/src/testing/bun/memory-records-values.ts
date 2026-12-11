import { assetReferenceSchema } from "pstdio-api-contracts";
import type { AssetReference, RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import type { Json, Schema } from "pstdio-records";
import { canonicalJson } from "pstdio-sync-contracts";

export const memoryFingerprint = (value: unknown) =>
  new Bun.CryptoHasher("sha256").update(canonicalJson(value as Json)).digest("hex");
export const encodeMemoryToken = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
export const decodeMemoryToken = (token: string) => {
  try {
    return JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid Records token");
  }
};
export const memorySchema = (owner: string, kinds: RecordKindDeclarations) => {
  const valid = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
  if (!valid.test(owner)) throw new Error("Invalid Records owner");
  const schema: Schema = Object.fromEntries(
    Object.entries(kinds).map(([kind, declaration]) => {
      if (!valid.test(kind)) throw new Error(`Invalid record kind: ${kind}`);
      return [
        `${owner}/${kind}`,
        {
          indexes: declaration.indexes?.map((index) => [...(index.equality ?? []), ...(index.orderBy ?? [])]),
          text: declaration.text && [...declaration.text],
          refs: declaration.refs,
        },
      ];
    }),
  );
  return schema;
};
export const memoryAssetRefs = (value: unknown) => {
  const refs: AssetReference[] = [],
    pending = [value];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if (!Array.isArray(node) && "$asset" in node) refs.push(assetReferenceSchema.parse(node.$asset));
    pending.push(...Object.values(node));
  }
  return refs;
};
