import { ancestors, isUnder } from "./paths";
import { mergeText } from "./text";
import type { Change, Save } from "./types";

const overlap = (left: string, right: string) => left === right || isUnder(left, right) || isUnder(right, left);

// A later edit inside a replaced object must preserve the other keys. Keep
// both writes so the replacement and the leaf retain their own conflict bases.
const editsReplacedObject = (previous: Change, change: Change) => {
  const paths = [...(change.unset ?? []), ...Object.keys(change.set ?? {})];
  return paths.some((path) =>
    ancestors(path).some((parent) => {
      const value = previous.set?.[parent];
      return value !== null && typeof value === "object" && !Array.isArray(value);
    }),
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
  const clearSets = (path: string) => {
    for (const previous of Object.keys(set)) {
      if (!overlap(previous, path)) continue;
      // Replacing a locally-written ancestor also removed its old canonical children.
      if (isUnder(path, previous) && !unset.includes(previous)) unset.push(previous);
      delete set[previous];
    }
  };
  for (const path of source.unset ?? []) {
    clearSets(path);
    if (!unset.includes(path)) unset.push(path);
    bases[path] = source.pbase?.[path] ?? base;
  }
  for (const [path, value] of Object.entries(source.set ?? {})) {
    clearSets(path);
    unset = unset.filter((previous) => previous !== path && !isUnder(previous, path));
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
    if (previous && (previous.change.kind !== change.kind || editsReplacedObject(previous.change, change))) flush();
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
