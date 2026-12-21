import * as Y from "yjs";
import { nativeStructureCovers } from "./span-index";
import { nativeDocumentSpans } from "./spans";

export { normalizeNativeGraphAsync } from "./graph-work";
export { type NativeClockId, NativeGraphError, nativeId, sameNativeIdentity } from "./span-types";
export const nativeStateBytes = (state: string) => new Uint8Array(Buffer.from(state, "base64"));
export const encodeNativeState = (document: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");

export const withNativeDocument = <T>(state: string | undefined, work: (document: Y.Doc) => T) => {
  const document = new Y.Doc({ gc: false });
  try {
    if (state) Y.applyUpdate(document, nativeStateBytes(state));
    return work(document);
  } finally {
    document.destroy();
  }
};

/** Preserve each supplied closed graph's identity while resolving ordinary accepted remote history. */
export const mergeNativeGraphs = (states: string[]) =>
  withNativeDocument(undefined, (document) => {
    for (const state of states) Y.applyUpdate(document, nativeStateBytes(state));
    return encodeNativeState(document);
  });

/** One versioned structured normal form. Supported raw Core/Yjs histories need no legacy digest adapter. */
export const normalizeNativeGraph = (state: string) => withNativeDocument(state, nativeDocumentSpans);

export const nativeGraphCovers = (have: string, required: string) => {
  const h = normalizeNativeGraph(have);
  const r = normalizeNativeGraph(required);
  if (h.seed !== r.seed && (r.seed || r.index.spans.length)) return false;
  if (!nativeStructureCovers(h.index, r.index)) return false;
  // Required-first maintained replay is the content check: official UTF16 cuts can change a live unit.
  const replay = withNativeDocument(required, (document) => {
    Y.applyUpdate(document, nativeStateBytes(have));
    return encodeNativeState(document);
  });
  return normalizeNativeGraph(replay).digest === h.digest;
};
