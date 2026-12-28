import type { createLegacyRecordStorage } from "pst-sync/records";
import type { Json } from "pst-sync-contracts";
import type { CollectionScope, KvScope, SetCollectionItemInput, SetKvInput } from "./legacy-types";

type Scoped = ReturnType<ReturnType<typeof createLegacyRecordStorage>["scope"]>;

// The SDK compatibility calls resolve to the same owner records on both backends.
export function legacyService(scopeFor: (scope: KvScope) => Promise<Scoped | null>) {
  const requireScope = async (scope: KvScope) => {
    const storage = await scopeFor(scope);
    if (!storage) throw new Error("Storage owner not found");
    return storage;
  };
  const collectionFor = async (scope: CollectionScope) => (await requireScope(scope)).collection(scope.collection);
  const getKv = async (scope: KvScope, key: string) => {
    const value = await (await scopeFor(scope))?.kv.get(key);
    return value === undefined ? null : { ...scope, key, value_json: value };
  };
  const getCollectionItem = async (scope: CollectionScope, itemId: string) => {
    const item = await (await scopeFor(scope))?.collection(scope.collection).get(itemId);
    return item ? { ...scope, item_id: item.id, value_json: item.value, sort_order: item.sortOrder } : null;
  };
  return {
    getKv,
    listKv: async (scope: KvScope) =>
      ((await (await scopeFor(scope))?.kv.list()) ?? []).map((record) => ({
        ...scope,
        key: record.recordId,
        value_json: record.value,
      })),
    setKv: async (input: SetKvInput) => {
      await (await requireScope(input)).kv.set(input.key, input.value_json as Json);
      return getKv(input, input.key);
    },
    deleteKv: async (scope: KvScope, key: string) => (await scopeFor(scope))?.kv.delete(key) ?? false,
    getCollectionItem,
    readCollectionItem: async (scope: CollectionScope, itemId: string) => {
      const item = await (await scopeFor(scope))?.collection(scope.collection).read(itemId);
      return item ? { value_json: item.value, revision: item.revision } : undefined;
    },
    listCollection: async (scope: CollectionScope) =>
      ((await (await scopeFor(scope))?.collection(scope.collection).list()) ?? []).map((item) => ({
        ...scope,
        item_id: item.id,
        value_json: item.value,
        sort_order: item.sortOrder,
      })),
    setCollectionItem: async (input: SetCollectionItemInput) => {
      await (await collectionFor(input)).set(input.item_id, input.value_json as Json, input.sort_order);
      return getCollectionItem(input, input.item_id);
    },
    updateCollectionItem: async (input: SetCollectionItemInput) =>
      (await collectionFor(input)).update(input.item_id, input.value_json as Json),
    updateCollectionItemIfUnchanged: async (input: SetCollectionItemInput & { revision: string }) =>
      (await collectionFor(input)).updateIfUnchanged(input.item_id, input.revision, input.value_json as Json),
    createCollectionItemIfAbsent: async (input: SetCollectionItemInput) =>
      (await collectionFor(input)).createIfAbsent(input.item_id, input.value_json as Json, input.sort_order),
    deleteCollectionItem: async (scope: CollectionScope, itemId: string) => (await collectionFor(scope)).delete(itemId),
    deleteCollectionItemIfValue: async (scope: CollectionScope, itemId: string, value: unknown) =>
      (await collectionFor(scope)).deleteIfValue(itemId, value as Json),
  };
}
