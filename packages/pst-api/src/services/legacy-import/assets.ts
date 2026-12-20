import { isDeepStrictEqual } from "node:util";
import { assetReferenceSchema } from "pstdio-api-contracts";
import { canonicalExtensionId, historicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordRow } from "pstdio-db";
import type { Json, JsonObject, Store } from "pstdio-records";
import { createAssetBytesStorage } from "pstdio-storage";
import { orderedBody } from "pstdio-sync/records";
import type { RecordPlan } from "./record-stage";

export const withAsset = (value: JsonObject, asset: Json) => {
  if (Object.hasOwn(value, "$asset")) throw new Error("Legacy value collides with reserved asset address");
  return asset === null ? value : { ...value, $asset: assetReferenceSchema.parse(asset) };
};

export const legacyAssetVerifier = (root: string, projectId: string) => {
  const bytes = createAssetBytesStorage(root, historicalExtensionId);
  return async (extension: string, row: LegacyRecordRow) => {
    const original = row.canonical && !row.canonical.deleted ? orderedBody(row.canonical).asset : null;
    const owner = { workbenchId: projectId, extensionId: canonicalExtensionId(extension) };
    const assets = [original];
    if (!row.deleted && row.asset && !isDeepStrictEqual(row.asset, original))
      assets.push(assetReferenceSchema.parse(row.asset));
    for (const asset of assets) {
      if (!asset) continue;
      try {
        await bytes.verify(owner, assetReferenceSchema.parse(asset));
      } catch (error) {
        // The released reader uses this same byte owner. A previously missing file
        // stays missing and may be fetched later. A present, damaged file blocks import.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  };
};

export const stageTransfers = async (store: Store, plan: RecordPlan) => {
  const owners = new Map(plan.owners.map((o) => [o.id, canonicalExtensionId(o.extensionId)]));
  const prefix = Number(store.meta().legacy?.transfers ?? 0);
  let copied = 0;
  for await (const page of plan.source.transfers(plan.projectId)) {
    const stagedAdd = page.map(({ ownerId, operation, expected, at, cancelled }) => {
      const owner = owners.get(ownerId);
      if (
        !owner ||
        !operation ||
        !Number.isSafeInteger(at) ||
        (cancelled !== null && (!Number.isSafeInteger(cancelled) || !cancelled))
      )
        throw new Error("Invalid legacy transfer");
      const asset = assetReferenceSchema.parse(expected);
      return { owner, operation, at, cancelled, expected: [asset.sha256], assets: [asset] };
    });
    const transfers = copied + page.length;
    if (copied >= prefix) store.commit({ stagedAdd, meta: { legacy: { ...store.meta().legacy, transfers } } });
    else if (transfers > prefix) throw new Error("Incomplete staged transfer page");
    for (const entry of stagedAdd)
      if (!isDeepStrictEqual(store.staged(entry.owner, entry.operation), entry))
        throw new Error("Staged transfer verification failed");
    copied = transfers;
  }
  if (copied < prefix || copied !== plan.owners.reduce((n, o) => n + o.assetTransfers, 0))
    throw new Error("Staged transfer count mismatch");
};
