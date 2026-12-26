import { isDeepStrictEqual } from "node:util";
import { assetReferenceSchema, resourceActivityOwnerId } from "pst-api-contracts";
import { canonicalExtensionId, historicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordRow } from "pst-db";
import { createAssetBytesStorage, importAssetTransfer, importAssetVersion } from "pst-storage";
import { orderedBody } from "pst-sync/records";
import { publishedExtensionsId } from "pst-sync-contracts";
import type { Json, JsonObject, Store } from "pstdio-records";
import type { RecordPlan } from "./record-stage";

export const coreAssetOwner = (owner: string) => owner === publishedExtensionsId || owner === resourceActivityOwnerId;
export const withAsset = (value: JsonObject, asset: Json) => {
  if (Object.hasOwn(value, "$asset")) throw new Error("Legacy value collides with reserved asset address");
  return asset === null ? value : { ...value, $asset: assetReferenceSchema.parse(asset) };
};

export const legacyAssetVerifier = (root: string, projectId: string) => {
  const bytes = createAssetBytesStorage(root, historicalExtensionId);
  const verify = async (owner: Parameters<typeof bytes.verify>[0], asset: Parameters<typeof bytes.verify>[1]) => {
    try {
      await bytes.verify(owner, asset);
    } catch (error) {
      // The released reader uses this same byte owner. A previously missing file
      // stays missing and may be fetched later. A present, damaged file blocks import.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
  return async (extension: string, row: LegacyRecordRow) => {
    const original = row.canonical && !row.canonical.deleted ? orderedBody(row.canonical).asset : null;
    const owner = { workbenchId: projectId, extensionId: canonicalExtensionId(extension) };
    const assets = [original];
    if (!row.deleted && row.asset && !isDeepStrictEqual(row.asset, original))
      assets.push(assetReferenceSchema.parse(row.asset));
    for (const asset of assets) {
      if (!asset) continue;
      if (coreAssetOwner(extension)) {
        await importAssetVersion(root, projectId, extension, "core", assetReferenceSchema.parse(asset));
        continue;
      }
      await verify(owner, assetReferenceSchema.parse(asset));
    }
  };
};

type TransferPage = ReturnType<RecordPlan["source"]["transfers"]> extends AsyncGenerator<infer Page> ? Page : never;
const transferPage = async (plan: RecordPlan, owners: Map<number, string>, page: TransferPage) => {
  const stagedAdd = [];
  for (const { ownerId, operation, expected, at, cancelled } of page) {
    const owner = owners.get(ownerId);
    if (
      !owner ||
      !operation ||
      !Number.isSafeInteger(at) ||
      (cancelled !== null && (!Number.isSafeInteger(cancelled) || !cancelled))
    )
      throw new Error("Invalid legacy transfer");
    const asset = assetReferenceSchema.parse(expected);
    if (coreAssetOwner(owner) && cancelled === null)
      await importAssetTransfer(plan.storageRoot, plan.projectId, owner, "core", asset, operation);
    stagedAdd.push({
      owner: coreAssetOwner(owner) ? "core" : owner,
      operation,
      at,
      cancelled,
      expected: [asset.sha256],
      assets: [asset],
    });
  }
  return stagedAdd;
};

export const stageTransfers = async (store: Store, plan: RecordPlan) => {
  const owners = new Map(plan.owners.map((o) => [o.id, canonicalExtensionId(o.extensionId)]));
  const prefix = Number(store.meta().legacy?.transfers ?? 0);
  let copied = 0;
  for await (const page of plan.source.transfers(plan.projectId)) {
    const stagedAdd = await transferPage(plan, owners, page);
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
