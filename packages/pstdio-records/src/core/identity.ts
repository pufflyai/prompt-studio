import type { RecordState, Stamps } from "./types";

/** A pending create has no canonical identity; an empty canonical record still does. */
export const canonicalOf = (record: RecordState | undefined) => {
  if (!record) return undefined;
  const stamped = Object.keys(record.stamps).length > 0;
  const exists = record.deleted || record.rev > 0 || stamped || (record.canon === null && !record.vdeleted);
  if (!exists) return undefined;
  // The marker survives refounding at position zero and subsequent optimistic edits.
  const stamps: Stamps = stamped ? record.stamps : { "#exists": [record.rev, ""] };
  return { ...record, val: record.canon ?? record.val, canon: null, stamps, vdeleted: record.deleted };
};
