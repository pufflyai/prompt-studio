import * as Y from "yjs";

const toB64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

const FIELD = "t";

/** Merge updates (or states) into one state; returns base64 state and text. */
export function mergeText(states: (string | undefined)[]) {
  const doc = new Y.Doc();
  try {
    for (const s of states) if (s) Y.applyUpdate(doc, fromB64(s));
    const text = doc.getText(FIELD).toString();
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
    return doc.getText(FIELD).toString() === value;
  } finally {
    doc.destroy();
  }
}

/**
 * Produce a Yjs update that turns the document at `state` into `next`, by a minimal
 * prefix/suffix splice. Authors call this; the update merges with concurrent typing.
 */
export function textEdit(state: string | undefined, next: string, clientID?: number) {
  const doc = new Y.Doc();
  if (clientID !== undefined) doc.clientID = clientID;
  if (state) Y.applyUpdate(doc, fromB64(state));
  const before = Y.encodeStateVector(doc);
  const t = doc.getText(FIELD);
  const cur = t.toString();
  let start = 0;
  while (start < cur.length && start < next.length && cur[start] === next[start]) start++;
  let endCur = cur.length;
  let endNext = next.length;
  while (endCur > start && endNext > start && cur[endCur - 1] === next[endNext - 1]) {
    endCur--;
    endNext--;
  }
  doc.transact(() => {
    if (endCur > start) t.delete(start, endCur - start);
    if (endNext > start) t.insert(start, next.slice(start, endNext));
  });
  const update = toB64(Y.encodeStateAsUpdate(doc, before));
  doc.destroy();
  return update;
}
