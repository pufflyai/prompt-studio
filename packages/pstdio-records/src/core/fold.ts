import { isUnder } from "./paths";
import { mergeText } from "./text";
import type { Change, Save } from "./types";

const requiresSeparateSave = (previous: Change, change: Change, base: number) => {
  const paths = [...(change.unset ?? []), ...Object.keys(change.set ?? {})];
  // Replay applies text last within a change. If a text declaration was removed
  // offline, folding a later plain edit into that change would reverse their order.
  if (paths.some((path) => Object.hasOwn(previous.text!, path))) return true;
  // An earlier write can clear a conflict that a later, older base still sees.
  if (paths.some((path) => previous.pbase![path] > (change.pbase?.[path] ?? base))) return true;
  // A concurrent sibling edit can reject the parent but accept the child.
  // Keep both conflict decisions and the order of object replacements.
  const fields = [...Object.keys(previous.pbase!), ...Object.keys(previous.text!)];
  return [...paths, ...Object.keys(change.text ?? {})].some((path) =>
    fields.some((field) => isUnder(field, path) || isUnder(path, field)),
  );
};

const foldChange = (target: Change, source: Change, base: number) => {
  if (target.del) return;
  if (source.del) {
    target.del = true;
    return;
  }
  const set = target.set!;
  let unset = target.unset!;
  const bases = target.pbase!;
  for (const path of source.unset ?? []) {
    delete set[path];
    if (!unset.includes(path)) unset.push(path);
    bases[path] = source.pbase?.[path] ?? base;
  }
  for (const [path, value] of Object.entries(source.set ?? {})) {
    unset = unset.filter((previous) => previous !== path);
    target.unset = unset;
    set[path] = value;
    bases[path] = source.pbase?.[path] ?? base;
  }
  for (const [path, update] of Object.entries(source.text ?? {})) {
    target.text![path] = target.text![path] ? mergeText([target.text![path], update]).state : update;
  }
};

/** Conditional and multi-record groups keep their order and atomic boundary. */
export const fold = (saves: Save[], device: string, nextId: () => string) => {
  const output: Save[] = [];
  const records = new Map<string, { change: Change; first: Save; supersedes: string[] }>();
  const flush = () => {
    for (const { change, first, supersedes } of records.values()) {
      const folded: Change = { id: change.id, kind: change.kind };
      if (change.del) folded.del = true;
      else {
        folded.set = change.set;
        if (change.unset!.length) folded.unset = change.unset;
        if (Object.keys(change.text!).length) folded.text = change.text;
        if (Object.keys(change.pbase!).length) folded.pbase = change.pbase;
      }
      output.push({
        id: nextId(),
        device,
        base: first.base,
        changes: [folded],
        at: first.at,
        supersedes,
        ...(first.actor ? { actor: first.actor } : {}),
      });
    }
    records.clear();
  };
  let actor: string | undefined;
  for (const save of saves) {
    if (save.legacyCreate || save.conditional || save.changes.length !== 1) {
      flush();
      output.push(save);
      continue;
    }
    if (records.size && actor !== save.actor) flush();
    actor = save.actor;
    const change = save.changes[0];
    // A competing create can have assigned this id a different kind while
    // we were offline. Preserve the outcome of each kind independently.
    const previous = records.get(change.id);
    if (previous && (previous.change.kind !== change.kind || requiresSeparateSave(previous.change, change, save.base)))
      flush();
    let target = records.get(change.id);
    if (!target) {
      target = {
        change: { id: change.id, kind: change.kind, set: {}, unset: [], text: {}, pbase: {} },
        first: save,
        supersedes: [],
      };
      records.set(change.id, target);
    }
    target.supersedes.push(save.id, ...(save.supersedes ?? []));
    foldChange(target.change, change, save.base);
  }
  flush();
  return output;
};
