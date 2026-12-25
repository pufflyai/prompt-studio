import { recordTextRoot, textDocumentKeys } from "pst-sync-contracts";
import * as Y from "yjs";
import { nativeHash } from "./binding";
import { NativeGraphError, nativeId } from "./span-types";

// Released sources store the seed and import provenance in top-level maps.
// Bind their exact identities into the proof but never expose map clocks as
// editable characters, deletion targets, or origins in a native frame.
export const nativeTextHistory = (document: Y.Doc) => {
  let root: "t" | "content";
  try {
    root = recordTextRoot(document.share);
  } catch {
    throw new NativeGraphError("Unrelated native root");
  }
  if (root === "t") return { root };
  const maps = new Map<unknown, string>();
  for (const name of document.share.keys()) {
    if (name !== root) maps.set(document.getMap(name), name);
  }
  const seeds = document.getMap<string>(textDocumentKeys.seeds);
  const [seed] = seeds;
  if (
    seeds.size !== 1 ||
    !seed ||
    typeof seed[1] !== "string" ||
    nativeHash(Buffer.from(seed[1], "base64")) !== seed[0]
  )
    throw new NativeGraphError("Invalid released text history");
  const entries: string[] = [];
  return {
    root,
    seed: seed[0],
    entries,
    append(item: Y.Item) {
      const name = maps.get(item.parent);
      if (
        !name ||
        item.parentSub === null ||
        item.id.client >= 2 ** 32 ||
        !(item.content instanceof Y.ContentAny || (item.deleted && item.content instanceof Y.ContentDeleted))
      )
        throw new NativeGraphError("Unsupported released text metadata");
      entries.push(
        nativeHash(
          JSON.stringify([
            name,
            item.parentSub,
            nativeId(item.id),
            nativeId(item.origin),
            nativeId(item.rightOrigin),
            item.length,
            item.deleted,
            item.deleted ? null : item.content.getContent(),
          ]),
        ),
      );
    },
  };
};
