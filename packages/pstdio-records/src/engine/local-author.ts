import { checkLimits, validateChanges } from "../core/limits";
import { type Change, pos, type Save } from "../core/types";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { type CachedOutcomes, saveSequence } from "./admissions";
import { completeTexts, validateKinds } from "./authoring";
import type { SaveOptions } from "./replica";
import { canonicalOf, pendingIndex, textStateOf, visible, withoutNoops } from "./state";

// A later readable batch cannot prove we observed edits in a gap. Keep this
// bound on queued saves even after a complete snapshot repairs the replica.
const observedBase = (changes: Change[], base: number, firstUnread?: number) => {
  if (firstUnread === undefined) return base;
  const ceiling = pos(firstUnread, 0) - 1;
  for (const { pbase } of changes) {
    if (!pbase) continue;
    for (const path of Object.keys(pbase)) pbase[path] = Math.min(pbase[path], ceiling);
  }
  return Math.min(base, ceiling);
};

/** Shared actual Core completion, including every other change in the atomic Save. */
export const planLocalAuthor = (
  read: StoreReadView,
  device: string,
  pending: PendingEntry[],
  input: Change[],
  options: SaveOptions & { at?: number } = {},
  cached?: CachedOutcomes,
) => {
  const schema = read.schema;
  validateChanges(input, schema);
  let changes = structuredClone(input);
  const current = read.getMany(changes.map((change) => ({ id: change.id })));
  validateKinds(changes, current);
  const before = pendingIndex(pending.map((entry) => entry.save));
  completeTexts(changes, (id, path) => textStateOf(current.get(id), before.get(id) ?? [], id, path));
  if (!options.conditional) changes = withoutNoops(changes, current);
  const meta = read.meta();
  if (
    options.base !== undefined &&
    (!Number.isSafeInteger(options.base) || options.base < 0 || options.base > meta.appliedPos)
  )
    throw new Error("Invalid observed position");
  let id = options.id;
  let saveN = meta.saveN + 1;
  if (id === undefined) {
    const ids = saveSequence(read, device, meta.saveN, pending, cached);
    id = changes.length ? ids.next() : ids.noop();
    saveN = ids.saveN;
  }
  const save: Save = {
    id,
    device,
    base: observedBase(changes, options.base ?? meta.appliedPos, meta.quarantined[0]),
    changes,
    at: options.at ?? Date.now(),
    ...(options.conditional ? { conditional: true } : {}),
    ...(options.actor ? { actor: options.actor } : {}),
  };
  const next = [...pending, { save, batch: null }];
  const index = pendingIndex(next.map((entry) => entry.save));
  const kinds = new Map(changes.map((change) => [change.id, change.kind]));
  const puts = [...kinds].flatMap(([id, kind]) => {
    const record = visible(id, kind, canonicalOf(current.get(id)), index.get(id));
    return record ? [record] : [];
  });
  checkLimits(puts);
  return { save, next, index, kinds, puts, meta, saveN };
};
