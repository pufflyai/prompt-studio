import { visibleJson } from "../store/document-storage";
import { drainPendingFault } from "./comparison-pending";
import type { DictionaryFault, DictionaryHead } from "./comparison-state";
import type { ModelProfiles } from "./profiles";

const clearFault = (profiles: ModelProfiles, head: DictionaryHead, fault: DictionaryFault, check = () => true) => {
  const { dictionary } = profiles;
  return dictionary.store.readModelPlan(() => {
    const now = dictionary.head(head.key);
    if ((now?.gen !== fault.gen && now?.pending !== fault.gen) || now?.health !== head.health || !check()) return false;
    dictionary.statements
      .get("DELETE FROM rm_dictionary_faults WHERE key=? AND gen=? AND sha256=?")
      .run(head.key, fault.gen, fault.sha256);
    return true;
  });
};

const repairCurrent = async (
  profiles: ModelProfiles,
  head: DictionaryHead,
  fault: DictionaryFault,
  signal: AbortSignal,
) => {
  const { statements, owner, values, store } = profiles.dictionary;
  let after = [fault.after_model, fault.after_item, fault.after_field];
  for (;;) {
    signal.throwIfAborted();
    const roots = statements
      .get(`SELECT model,item,field FROM rm_value_refs
      WHERE owner=? AND sha256=? AND (model,item,field)>(?,?,?)
      ORDER BY model,item,field LIMIT 500`)
      .all(owner, fault.sha256, ...after) as { model: string; item: string; field: string }[];
    for (const root of roots) {
      signal.throwIfAborted();
      const current = profiles.currentString(root.model, root.item, root.field);
      if (!current) continue;
      const identity = values.identity(current.value);
      if (identity.sha256 !== fault.sha256 || identity.byteLength !== fault.byte_length) continue;
      const prepared = await values.prepareValue(current.value, signal);
      try {
        const restored = clearFault(profiles, head, fault, () => {
          signal.throwIfAborted();
          const source = statements
            .get(`SELECT ${visibleJson} AS val FROM items WHERE id=? AND vdel=0`)
            .get(root.item) as {
            val: string;
          } | null;
          return source?.val === current.source && current.check();
        });
        if (restored) return true;
      } finally {
        prepared.close();
      }
    }
    if (roots.length < 500) return false;
    const last = roots.at(-1)!;
    after = [last.model, last.item, last.field];
    store.readModelPlan(() =>
      statements
        .get(`UPDATE rm_dictionary_faults SET after_model=?,after_item=?,after_field=?
      WHERE key=? AND gen=? AND sha256=?`)
        .run(...after, head.key, fault.gen, fault.sha256),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

const repairPrepared = async (
  profiles: ModelProfiles,
  head: DictionaryHead,
  fault: DictionaryFault,
  signal: AbortSignal,
) => {
  const witness = await profiles.dictionary.values.recoverPreparation(
    { sha256: fault.sha256, byteLength: fault.byte_length },
    signal,
  );
  if (!witness) return false;
  try {
    signal.throwIfAborted();
    return clearFault(profiles, head, fault);
  } finally {
    witness.close();
  }
};

/** Actual owned/current exact bytes repair a class; otherwise build a new generation from current items. */
export const recoverComparison = async (profiles: ModelProfiles, key: string, signal: AbortSignal) => {
  const { dictionary } = profiles;
  const { store, statements } = dictionary;
  const head = dictionary.head(key);
  if (!head || head.available) return;
  const gen = head.pending ?? head.gen;
  const faults = statements
    .get("SELECT * FROM rm_dictionary_faults WHERE key=? AND gen=? ORDER BY sha256 LIMIT 500")
    .all(key, gen) as DictionaryFault[];
  for (const fault of faults) {
    if (await repairPrepared(profiles, head, fault, signal)) continue;
    if (await repairCurrent(profiles, head, fault, signal)) continue;
    if (head.pending) await drainPendingFault(profiles, head, fault, signal);
  }
  if (head.pending) return;
  store.readModelPlan(() => {
    signal.throwIfAborted();
    const now = dictionary.head(key);
    if (now?.gen !== head.gen || now.health !== head.health) return;
    if (!statements.get("SELECT 1 FROM rm_dictionary_faults WHERE key=? AND gen=? LIMIT 1").get(key, head.gen))
      statements.get("UPDATE rm_dictionaries SET available=1 WHERE key=?").run(key);
  });
  if (!dictionary.head(key)?.available) dictionary.replacement(key);
};
