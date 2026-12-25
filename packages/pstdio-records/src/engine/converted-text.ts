import * as Y from "yjs";
import { textRoot } from "../core/text";
import { nativeGraphCovers } from "../native/graph";

const load = (doc: Y.Doc, state: string) => {
  Y.applyUpdate(doc, Buffer.from(state, "base64"));
  if (doc.store.pendingStructs || doc.store.pendingDs) throw new Error("Incomplete imported text");
  return textRoot(doc);
};

// Released histories carry a genesis map alongside their text, outside the
// single-root native format. Require a common seed and replay the entire
// confirmed history first, including its deletions. A vector alone misses deletes.
export const coversImportedText = (have: string, required: string) => {
  const local = new Y.Doc();
  const remote = new Y.Doc();
  try {
    load(local, required);
    load(remote, have);
    const seeded = local.share.has("text-seeds");
    if (seeded !== remote.share.has("text-seeds")) return false;
    if (!seeded) return nativeGraphCovers(have, required);
    const [seed] = local.getMap("text-seeds").keys();
    if (!remote.getMap("text-seeds").has(seed!)) return false;
    load(local, have);
    return Buffer.from(Y.encodeStateAsUpdate(local)).equals(Y.encodeStateAsUpdate(remote));
  } finally {
    local.destroy();
    remote.destroy();
  }
};
