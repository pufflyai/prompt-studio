import { collectionMoveMarkerId, collectionRecordPrefix, storageRecordId } from "./namespaces";
import { parts } from "./ordered-forward-base";
import { isOrderedMoveOperation, type OrderedRecordMove, prepareOrderedMove } from "./ordered-move";
import type { OrderedOperation, OrderedRecord } from "./ordered-operation";
import { orderedBody } from "./ordered-projection";

type Reader = (ids: string[]) => Promise<ReadonlyMap<string, OrderedRecord>>;
type Prepared = { operation: OrderedOperation; identity: string };
export const collectionItem = (recordId: string) => {
  const value = parts(recordId);
  if (value?.length !== 5 || value[2] !== "collection") return undefined;
  return { scopeType: value[0]!, scopeId: value[1]!, name: value[3]!, itemId: value[4]! };
};
export const collectionMarker = (recordId: string) => {
  const value = parts(recordId);
  if (value?.length !== 4 || value[2] !== "collection-moved") return undefined;
  return { scopeType: value[0]!, scopeId: value[1]!, name: value[3]! };
};

export const live = (record: OrderedRecord | undefined): record is OrderedRecord => !!record && !record.deleted;

/** Whether a lifetime stamp names a host collection move, either pending or in relay order. */
export const writtenByMove = (lifetime: string) => {
  const stamp = parts(lifetime);
  // Canonical stamps are ["canonical", epoch, operationId]; pending ones ["pending", operationId, fingerprint].
  const operationId = stamp?.[0] === "pending" ? stamp[1] : stamp?.[2];
  return stamp?.[0] !== "initial" && !!operationId && isOrderedMoveOperation({ operationId });
};

export const keyPrefixes = async (
  canonical: Reader,
  collections: { scopeType: string; scopeId: string; name: string }[],
) => {
  const ids = [...new Set(collections.map((item) => collectionMoveMarkerId(item.scopeType, item.scopeId, item.name)))];
  const markers = await canonical(ids);
  return (scopeType: string, scopeId: string, name: string) => {
    const marker = markers.get(collectionMoveMarkerId(scopeType, scopeId, name));
    const keyPrefix = live(marker)
      ? (orderedBody(marker).value as { keyPrefix?: unknown } | null)?.keyPrefix
      : undefined;
    return typeof keyPrefix === "string" ? keyPrefix : undefined;
  };
};

/**
 * Moves for old collection items that are still live although their collection moved: a refused or
 * skipped page, or an old-format create from a device that had not seen the marker. Every device
 * plans them for the records a sync changed; conditional moves make duplicates converge.
 */
export const planCatchUpMoves = async (input: {
  changed: Iterable<string>;
  canonical: Reader;
  list: (prefix: string) => Promise<string[]>;
}) => {
  const collections = new Map<string, { scopeType: string; scopeId: string; name: string; items: Set<string> }>();
  const whole = new Set<string>();
  const entry = (scopeType: string, scopeId: string, name: string) => {
    const key = collectionMoveMarkerId(scopeType, scopeId, name);
    const found = collections.get(key) ?? { scopeType, scopeId, name, items: new Set<string>() };
    collections.set(key, found);
    return { key, found };
  };
  for (const id of input.changed) {
    const item = collectionItem(id);
    if (item) entry(item.scopeType, item.scopeId, item.name).found.items.add(id);
    const marker = collectionMarker(id);
    if (marker) whole.add(entry(marker.scopeType, marker.scopeId, marker.name).key);
  }
  if (!collections.size) return [];
  const prefixFor = await keyPrefixes(input.canonical, [...collections.values()]);
  const moves: OrderedRecordMove[] = [];
  for (const [key, { scopeType, scopeId, name, items }] of collections) {
    const prefix = prefixFor(scopeType, scopeId, name);
    if (prefix === undefined) continue;
    // A listed projection can predate items created in the same sync, so keep the changed ones too.
    const ids = whole.has(key)
      ? [...new Set([...(await input.list(collectionRecordPrefix(scopeType, scopeId, name))), ...items])]
      : [...items];
    for (const from of ids)
      moves.push({ from, to: storageRecordId([scopeType, scopeId, "kv"], prefix + collectionItem(from)!.itemId) });
  }
  return moves;
};

/** Prepare catch-up moves in bounded groups; an item whose target is taken stays where it is. */
export const prepareCatchUpMoves = async (moves: OrderedRecordMove[], views: Reader) => {
  const prepared: Prepared[] = [];
  let pending = moves;
  while (pending.length) {
    const page = pending.slice(0, 100);
    const result = await prepareOrderedMove(await views(page.flatMap(({ from, to }) => [from, to])), {
      moves: page,
      field: ["value"],
      conflict: "skip",
    });
    if (result.operation) prepared.push({ operation: result.operation, identity: result.identity! });
    pending = [...result.remaining, ...pending.slice(100)];
  }
  return prepared;
};
