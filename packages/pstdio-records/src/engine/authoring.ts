import { mergeText } from "../core/text";
import type { Change, RecordState } from "../core/types";

export const validateKinds = (changes: Change[], current: Map<string, RecordState>) => {
  const kinds = new Map([...current].map(([id, record]) => [id, record.kind]));
  for (const change of changes) {
    const previous = kinds.get(change.id);
    if (previous && previous !== change.kind) throw new Error(`Record kind cannot change: ${change.id}`);
    kinds.set(change.id, change.kind);
  }
};

/** Later edits remain complete if an earlier conditional text-containing save is refused. */
export const completeTexts = (changes: Change[], state: (id: string, path: string) => string | undefined) => {
  const authored = new Map<string, string>();
  for (const change of changes) {
    if (!change.text) continue;
    for (const [path, update] of Object.entries(change.text)) {
      const key = JSON.stringify([change.id, path]);
      const complete = mergeText([authored.get(key) ?? state(change.id, path), update]).state;
      authored.set(key, complete);
      change.text[path] = complete;
    }
  }
};
