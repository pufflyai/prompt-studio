import * as Y from "yjs";
import { yieldNativeGraph } from "./graph-yield";
import { nativeDocumentSpansAsync } from "./spans";

/** The document remains owned across awaits; no borrowed Yjs value escapes the returned facts. */
export const normalizeNativeGraphAsync = async (state: string, signal: AbortSignal) => {
  signal.throwIfAborted();
  const document = new Y.Doc({ gc: false });
  try {
    document.getText("t");
    if (state) Y.applyUpdate(document, new Uint8Array(Buffer.from(state, "base64")));
    await yieldNativeGraph(signal);
    return await nativeDocumentSpansAsync(document, signal);
  } finally {
    document.destroy();
  }
};
