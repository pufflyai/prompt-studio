import { checkLimits, validateChanges } from "../core/limits";
import type { Change, Save } from "../core/types";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { completeTexts, validateKinds } from "./authoring";
import type { SaveOptions } from "./replica";
import { canonicalOf, pendingIndex, textStateOf, visible, withoutNoops } from "./state";

/** Shared actual Core completion, including every other change in the atomic Save. */
export const planLocalAuthor = (
  read: StoreReadView,
  device: string,
  pending: PendingEntry[],
  input: Change[],
  options: SaveOptions & { at?: number } = {},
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
  const save: Save = {
    id: options.id ?? `${device}:${changes.length ? meta.saveN + 1 : "noop"}`,
    device,
    base: options.base ?? meta.appliedPos,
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
  return { save, next, index, kinds, puts, meta };
};
