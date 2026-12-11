import type { AssetByteDomain, InternalAssetMetadata, StagedEntry, Store } from "pstdio-records";
import { type Asset, assetReferenceSchema, assetSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { assetKey, assetMetadataEntry, readAssetMetadata } from "./asset-metadata";
import type { CipherTransfer, RecordsAssetReferences, ScopedAssetDescriptor } from "./asset-types";

const descriptor = assetReferenceSchema.extend({ ownerId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/) });
type Mapping = Extract<InternalAssetMetadata, { type: "asset-reference" }>;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const parseReference = (value: ScopedAssetDescriptor) => descriptor.parse(value);
const checkOwner = (owner: string) => descriptor.shape.ownerId.parse(owner);
const mapping = (store: Store, ownerId: string, asset: Asset): Mapping => {
  checkOwner(ownerId);
  const entry = readAssetMetadata(store, "asset-reference", ownerId, assetKey(asset));
  if (entry && entry.type !== "asset-reference") throw new Error("Invalid asset reference metadata");
  return entry ?? { type: "asset-reference", ownerId, asset: assetSchema.parse(asset), current: null, versions: [] };
};
const current = (value: Mapping) => value.versions.find((entry) => entry.reference.blobId === value.current)?.reference;
const referenceKey = (value: ScopedAssetDescriptor) => JSON.stringify([value.ownerId, assetKey(value.asset)]);
const reverse = (store: Store, reference: ScopedAssetDescriptor) => {
  const previous = readAssetMetadata(store, "asset-blob", "", reference.blobId);
  if (
    previous &&
    (previous.type !== "asset-blob" ||
      previous.ownerId !== reference.ownerId ||
      assetKey(previous.asset) !== assetKey(reference.asset))
  )
    throw new Error("Cipher blob is bound to another asset identity");
  return assetMetadataEntry("", reference.blobId, {
    type: "asset-blob",
    ownerId: reference.ownerId,
    asset: reference.asset,
    blobId: reference.blobId,
  });
};
const addVersion = (value: Mapping, reference: ScopedAssetDescriptor) => {
  const previous = value.versions.find((entry) => entry.reference.blobId === reference.blobId);
  if (previous && !same(previous.reference, reference)) throw new Error("Cipher descriptor identity changed");
  if (!previous) value.versions.push({ reference, held: false });
};

/** Durable, non-outcome reference discovery in this exact Records file. Cipher bytes are files. */
export const createRecordsAssetReferences = (store: Store): RecordsAssetReferences => {
  const ready = () => store.durable();
  const persist = async (entries: StagedEntry[]) => {
    if (!entries.length) return;
    store.commit({ stagedAdd: entries });
    await store.durable();
  };
  const updateReferences = async (input: ScopedAssetDescriptor[], hold: boolean) => {
    const references = input.map(parseReference);
    const blobs = new Map<string, string>();
    for (const reference of references) {
      const key = referenceKey(reference);
      if (blobs.has(reference.blobId) && blobs.get(reference.blobId) !== key)
        throw new Error("Cipher blob is bound to another asset identity");
      blobs.set(reference.blobId, key);
    }
    await ready();
    const updates = new Map<string, Mapping>();
    const entries: StagedEntry[] = [];
    for (const reference of references) {
      const key = referenceKey(reference);
      let value = updates.get(key);
      if (!value) {
        value = mapping(store, reference.ownerId, reference.asset);
        updates.set(key, value);
      }
      addVersion(value, reference);
      if (!hold) value.current ??= reference.blobId;
      if (hold) value.versions.find((entry) => entry.reference.blobId === reference.blobId)!.held = true;
      entries.push(reverse(store, reference));
    }
    for (const value of updates.values()) entries.push(assetMetadataEntry(value.ownerId, assetKey(value.asset), value));
    await persist(entries);
  };
  const transfer = (ownerId: string, operationId: string, domain: AssetByteDomain) => {
    checkOwner(ownerId);
    if (!operationId) throw new Error("Internal transfer identity is required");
    const value = readAssetMetadata(store, "cipher-transfer", ownerId, operationId);
    if (value && value.type !== "cipher-transfer") throw new Error("Invalid internal transfer metadata");
    if (value && (value.domain ?? "original") !== domain) throw new Error("Internal transfer domain changed");
    return value;
  };
  const transferValue = (value: Extract<InternalAssetMetadata, { type: "cipher-transfer" }>): CipherTransfer => {
    const { type: _type, ...result } = value;
    return { ...result, domain: result.domain ?? "original" };
  };
  return {
    async get(ownerId, asset) {
      await ready();
      return current(mapping(store, ownerId, asset));
    },
    async versions(ownerId, asset) {
      await ready();
      return mapping(store, ownerId, asset).versions.map((entry) => entry.reference);
    },
    async set(input, expectedCurrent) {
      const reference = parseReference(input);
      await ready();
      const value = mapping(store, reference.ownerId, reference.asset);
      if (value.current !== expectedCurrent) return false;
      addVersion(value, reference);
      value.current = reference.blobId;
      const blob = reverse(store, reference);
      await persist([assetMetadataEntry(value.ownerId, assetKey(value.asset), value), blob]);
      return true;
    },
    remember: (references) => updateReferences(references, false),
    async held(references) {
      await ready();
      const held = new Set<string>();
      for (const reference of references.map(parseReference)) {
        const value = mapping(store, reference.ownerId, reference.asset);
        if (value.versions.some((entry) => entry.held && same(entry.reference, reference))) held.add(reference.blobId);
      }
      return held;
    },
    hold: (references) => updateReferences(references, true),
    async release(blobIds) {
      await ready();
      const updates = new Map<string, Mapping>();
      for (const blobId of new Set(blobIds)) {
        const source = readAssetMetadata(store, "asset-blob", "", blobId);
        if (!source) continue;
        if (source.type !== "asset-blob") throw new Error("Invalid asset reverse metadata");
        const key = JSON.stringify([source.ownerId, assetKey(source.asset)]);
        const value = updates.get(key) ?? mapping(store, source.ownerId, source.asset);
        updates.set(key, value);
        if (value.current === blobId) value.current = null;
        const version = value.versions.find((entry) => entry.reference.blobId === blobId);
        if (version) version.held = false;
      }
      await persist(
        [...updates.values()].map((value) => assetMetadataEntry(value.ownerId, assetKey(value.asset), value)),
      );
    },
    async beginTransfer(ownerId, operationId, expected, domain = "original") {
      const asset = assetSchema.parse(expected);
      await ready();
      const previous = transfer(ownerId, operationId, domain);
      if (previous) {
        if (assetKey(previous.expected) !== assetKey(asset)) throw new Error("Internal transfer identity changed");
        return transferValue(previous);
      }
      const value = {
        type: "cipher-transfer",
        ownerId,
        operationId,
        expected: asset,
        domain,
        status: "staging",
      } as const;
      await persist([assetMetadataEntry(ownerId, operationId, value)]);
      return transferValue(value);
    },
    async getTransfer(ownerId, operationId, domain = "original") {
      await ready();
      const value = transfer(ownerId, operationId, domain);
      return value && transferValue(value);
    },
    async finishTransfer(ownerId, operationId, expected, domain = "original") {
      await ready();
      const previous = transfer(ownerId, operationId, domain);
      if (!previous || assetKey(previous.expected) !== assetKey(expected))
        throw new Error("Internal transfer identity changed");
      await persist([assetMetadataEntry(ownerId, operationId, { ...previous, status: "complete" })]);
    },
  };
};
