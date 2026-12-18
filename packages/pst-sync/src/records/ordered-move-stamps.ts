import type { OrderedOperation, OrderedRecord } from "./ordered-operation";

type Stamps = OrderedRecord["stamps"];

/** Collection records wrap their value in a second "value" member. A move unwraps that field. */
export const movedValueStamps = (stamps: Stamps) => {
  const result: Stamps = {};
  const root = stamps["/value/value"] ?? stamps["/value"];
  if (root) result["/value"] = root;
  for (const [pointer, stamp] of Object.entries(stamps)) {
    if (pointer.startsWith("/value/value/")) result[pointer.slice(6)] = stamp;
  }
  return result;
};

/** A host move authors each created record immediately before its source deletion. */
export const collectionMovePairs = (move: OrderedOperation) => {
  const pairs = new Map<string, OrderedOperation["edits"][number]>();
  if (!move.operationId.startsWith("move:")) return pairs;
  for (let index = 1; index < move.edits.length; index++) {
    const source = move.edits[index]!;
    const target = move.edits[index - 1]!;
    if (
      source.deleted &&
      target.changes.some((change) => !change.path.length && "set" in change) &&
      source.recordId.includes(',"collection",') &&
      target.recordId.includes(',"kv",')
    )
      pairs.set(target.recordId, source);
  }
  return pairs;
};

export type ReadReceipt = (id: string, epoch: string) => Promise<{ fingerprint: string; state: string } | undefined>;

// A V1 move writes the target root in one operation. Source tombstones retain their original
// leaf stamps. Translate only the paths the offline writer actually observed at the source.
export const movedBaseStamps = async (
  observed: Stamps,
  old: OrderedRecord,
  target: OrderedRecord,
  receipt: ReadReceipt,
) => {
  const before = movedValueStamps(observed);
  const moved = movedValueStamps(old.stamps);
  const result: Stamps = { "": old.lifetime };
  for (const [pointer, stamp] of Object.entries(target.stamps)) if (stamp === old.lifetime) result[pointer] = stamp;
  for (const pointer of new Set([...Object.keys(before), ...Object.keys(moved)])) {
    const seen = before[pointer],
      current = moved[pointer];
    if (seen === current) continue;
    if (seen?.startsWith('["pending",') && current?.startsWith('["canonical",')) {
      const [, id, digest] = JSON.parse(seen) as string[];
      const [, epoch, actual] = JSON.parse(current) as string[];
      if (id === actual && (await receipt(id!, epoch!))?.fingerprint === digest) continue;
    }
    // A nonmatching stamp on this path causes the existing relay-order base check to skip it.
    result[pointer] = seen ?? old.lifetime;
  }
  return result;
};
