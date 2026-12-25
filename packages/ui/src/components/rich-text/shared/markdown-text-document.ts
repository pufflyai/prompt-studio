import { diffChars } from "diff";
import * as Y from "yjs";

// Records reserves writer IDs above the 32-bit Yjs range. Converted sources
// keep "content" but still need the session's admitted writer, including IME.
export const isRecordsDocument = (document: Y.Doc) =>
  document.share.has("t") || (document.clientID >= 2 ** 32 && document.share.has("text-seeds"));

type ChangeOrigin = "remote" | "history" | "composition" | "edit";
/** A rendering replica keeps composition edits based on the source the person still sees. */
export const createMarkdownTextDocument = (shared: Y.Doc, beforeRemote?: () => void, sharedOrigin?: object) => {
  // Records admits one specific Yjs writer. The session drains buffered input before
  // receiving peers and owns all tentative branches, so live edits can use that writer.
  const records = isRecordsDocument(shared);
  const root = shared.share.has("t") ? "t" : "content";
  const replica = records ? shared : new Y.Doc({ gc: false });
  if (!records) Y.applyUpdate(replica, Y.encodeStateAsUpdate(shared));
  const text = replica.getText(root);
  const localOrigin = Symbol("markdown-editor");
  const remoteOrigin = Symbol("markdown-remote");
  const history = new Y.UndoManager(text, { trackedOrigins: new Set([localOrigin]) });
  const listeners = new Set<(source: string, origin: ChangeOrigin) => void>();
  let composition: Y.Doc | undefined;
  let rendered = text.toString();
  let inputGroup: object | undefined;
  const stopCapturing = () => {
    history.stopCapturing();
    inputGroup = undefined;
  };
  const deliver = (source: string, origin: ChangeOrigin) => {
    rendered = source;
    for (const listener of listeners) listener(source, origin);
  };
  const publish = (origin: ChangeOrigin) => {
    const source = text.toString();
    if (source === rendered && origin === "remote") return;
    deliver(source, origin);
  };
  const applyRemote = () => {
    if (!records) Y.applyUpdate(replica, Y.encodeStateAsUpdate(shared, Y.encodeStateVector(replica)), remoteOrigin);
  };
  const receive = (_update?: Uint8Array, origin?: unknown) => {
    if (composition || origin === localOrigin || (records && origin === history)) return;
    // Pending editor changes still belong to the rendered replica's causal history.
    beforeRemote?.();
    applyRemote();
    publish("remote");
  };
  const send = (update: Uint8Array, origin: unknown) => {
    if (origin !== localOrigin && origin !== history) return;
    // The public session origin also belongs to other local callers. Own forwarding is already rendered.
    rendered = text.toString();
    if (!records) Y.applyUpdate(shared, update, sharedOrigin ?? localOrigin);
    if (origin === history) publish("history");
  };
  shared.on("update", receive);
  replica.on("update", send);
  return {
    get text() {
      return (composition ?? replica).getText(root);
    },
    write(source: string, group?: object) {
      const document = composition ?? replica;
      const target = document.getText(root);
      const changes = diffChars(target.toString(), source);
      const changed = changes.some((change) => change.added || change.removed);
      const captureTimeout = history.captureTimeout;
      if (!composition && changed && group) {
        // Publication cadence must not split one input-owned history group.
        if (group === inputGroup) history.captureTimeout = Number.POSITIVE_INFINITY;
        else stopCapturing();
      }
      try {
        document.transact(() => {
          let index = 0;
          for (const change of changes) {
            if (change.removed) target.delete(index, change.value.length);
            else {
              if (change.added) target.insert(index, change.value);
              index += change.value.length;
            }
          }
        }, localOrigin);
      } finally {
        history.captureTimeout = captureTimeout;
      }
      if (!composition && changed) inputGroup = group;
      rendered = target.toString();
      return !composition;
    },
    acceptDraft(captured: Y.UndoManager) {
      // The admitted child and the live document share exact Yjs IDs. Keep only the
      // child's undo ranges, excluding peer changes that arrived during admission.
      if (!records || !captured.undoStack.length) return;
      stopCapturing();
      history.clear(false, true);
      history.undoStack.push(...captured.undoStack);
    },
    applyLocalUpdate(update: Uint8Array) {
      const document = composition ?? replica;
      const before = document.getText(root).toString();
      stopCapturing();
      Y.applyUpdate(document, update, localOrigin);
      stopCapturing();
      if (!composition && before !== text.toString()) publish("edit");
    },
    setComposing(value: boolean) {
      if (Boolean(composition) === value) return;
      stopCapturing();
      if (value) {
        composition = new Y.Doc({ gc: false });
        Y.applyUpdate(composition, Y.encodeStateAsUpdate(replica));
        return;
      }
      const committed = composition!;
      composition = undefined;
      if (committed.getText(root).toString() === text.toString()) {
        committed.destroy();
        applyRemote();
        deliver(text.toString(), "remote");
        return;
      }
      // A single transaction owns the composition regardless of its time spent in the IME.
      try {
        Y.applyUpdate(replica, Y.encodeStateAsUpdate(committed, Y.encodeStateVector(replica)), localOrigin);
      } finally {
        committed.destroy();
      }
      stopCapturing();
      applyRemote();
      publish("composition");
    },
    subscribe(listener: (source: string, origin: ChangeOrigin) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    undo() {
      if (!composition) {
        stopCapturing();
        history.undo();
      }
    },
    redo() {
      if (!composition) {
        stopCapturing();
        history.redo();
      }
    },
    destroy() {
      shared.off("update", receive);
      replica.off("update", send);
      listeners.clear();
      history.destroy();
      composition?.destroy();
      if (!records) replica.destroy();
    },
  };
};
