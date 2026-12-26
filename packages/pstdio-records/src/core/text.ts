import * as Y from "yjs";

const toB64 = (u: Uint8Array) => Buffer.from(u.buffer, u.byteOffset, u.byteLength).toString("base64");
const fromB64 = (s: string) => Buffer.from(s, "base64");

// Released ordered documents keep their seeded "content" history. Changing the
// root name would strand all earlier deltas, including edits made while offline.
export const textRoot = (doc: Y.Doc) => {
  if (!doc.share.has("text-seeds") && !doc.share.has("content")) return doc.getText("t");
  if (doc.share.has("t") || doc.getMap("text-seeds").size !== 1)
    throw new Error("Cannot merge unrelated text histories");
  return doc.getText("content");
};

/** Merge updates (or states) into one state; returns base64 state and text. */
export function mergeText(states: (string | undefined)[]) {
  const doc = new Y.Doc();
  try {
    for (const s of states) if (s) Y.applyUpdate(doc, fromB64(s));
    const text = textRoot(doc).toString();
    const state = toB64(Y.encodeStateAsUpdate(doc));
    return { state, text };
  } finally {
    doc.destroy();
  }
}

/** An older graph may outlive its field. Check the string without encoding the entire state again. */
export function matchesText(state: string, value: string) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, fromB64(state));
    return textRoot(doc).toString() === value;
  } finally {
    doc.destroy();
  }
}

// Y.Text indexes UTF-16 code units. A split between the halves of a
// supplementary character would turn both surviving halves into U+FFFD.
const splitsPair = (s: string, offset: number) =>
  offset > 0 &&
  offset < s.length &&
  s.charCodeAt(offset - 1) >= 0xd800 &&
  s.charCodeAt(offset - 1) <= 0xdbff &&
  s.charCodeAt(offset) >= 0xdc00 &&
  s.charCodeAt(offset) <= 0xdfff;

/**
 * Produce a Yjs update that turns the document at `state` into `next`, by a minimal
 * prefix/suffix splice. Authors call this; the update merges with concurrent typing.
 */
export function textEdit(state: string | undefined, next: string, clientID?: number) {
  const doc = new Y.Doc();
  try {
    if (clientID !== undefined) doc.clientID = clientID;
    if (state) Y.applyUpdate(doc, fromB64(state));
    const before = Y.encodeStateVector(doc);
    const t = textRoot(doc);
    const cur = t.toString();
    // A common keystroke appends to a long document. Compare the prefix in one pass.
    let start = next.startsWith(cur) ? cur.length : 0;
    while (start < cur.length && start < next.length && cur[start] === next[start]) start++;
    if (splitsPair(cur, start) || splitsPair(next, start)) start--;
    let endCur = cur.length;
    let endNext = next.length;
    while (endCur > start && endNext > start && cur[endCur - 1] === next[endNext - 1]) {
      endCur--;
      endNext--;
    }
    if (splitsPair(cur, endCur) || splitsPair(next, endNext)) {
      endCur++;
      endNext++;
    }
    doc.transact(() => {
      if (endCur > start) t.delete(start, endCur - start);
      if (endNext > start) t.insert(start, next.slice(start, endNext));
    });
    return toB64(Y.encodeStateAsUpdate(doc, before));
  } finally {
    doc.destroy();
  }
}
