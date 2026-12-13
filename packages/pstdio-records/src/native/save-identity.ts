import type { Change, Save } from "../core/types";
import { nativeHash } from "./binding";

const changeValue = (change: Change) => ({
  id: change.id,
  kind: change.kind,
  ...(change.set && { set: change.set }),
  ...(change.unset && { unset: change.unset }),
  ...(change.del && { del: change.del }),
  ...(change.text && { text: change.text }),
  ...(change.pbase && { pbase: change.pbase }),
});

/** Fixed outer field order; actual change/map order is preserved because it may affect Core semantics. */
export const nativeSaveIdentity = (save: Save) => {
  const changes = save.changes.map(changeValue);
  const encoded = JSON.stringify({
    id: save.id,
    device: save.device,
    base: save.base,
    ...(save.conditional && { conditional: true }),
    changes,
    at: save.at,
    ...(save.actor !== undefined && { actor: save.actor }),
    ...(save.supersedes && { supersedes: save.supersedes }),
  });
  return { encoded, saveHash: nativeHash(encoded), changesHash: nativeHash(JSON.stringify(changes)) };
};
