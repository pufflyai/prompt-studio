import { runWorkbenchEffect } from "../workbench-effect";

let depth = 0;
const pending = new Map<object, () => void>();
const effects = new Map<object, () => void>();

export const notifyWorkbenchChange = (owner: object, notify: () => void) => {
  if (depth === 0) {
    runWorkbenchEffect("store subscriber", notify);
    return;
  }
  if (!pending.has(owner)) pending.set(owner, notify);
};

/** Drain store notifications before each owned effect. */
export const notifyWorkbenchEffect = (owner: object, effect: () => void) => {
  if (!effects.has(owner)) effects.set(owner, effect);
  if (depth === 0) batchWorkbenchChanges(() => {});
};

/** Commit related stores before their subscribers read the resulting workbench state. */
export const batchWorkbenchChanges = <Result>(commit: () => Result) => {
  depth++;
  try {
    return commit();
  } finally {
    depth--;
    if (depth === 0) {
      depth++;
      try {
        while (pending.size || effects.size) {
          while (pending.size) {
            const [owner, notify] = pending.entries().next().value!;
            pending.delete(owner);
            runWorkbenchEffect("store subscriber", notify);
          }
          const next = effects.entries().next().value;
          if (!next) continue;
          const [owner, effect] = next;
          effects.delete(owner);
          runWorkbenchEffect("workbench effect", effect);
        }
      } finally {
        depth--;
      }
    }
  }
};
