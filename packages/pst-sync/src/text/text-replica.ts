import { type RecordEditor, recordTextRoot } from "pst-sync-contracts";
import * as Y from "yjs";

export interface TextReplicaSnapshot {
  recordEditor?: RecordEditor;
  state: Uint8Array;
  seedId: string;
  sourceSeedId: string;
  sourceState?: Uint8Array;
}

/** Received history stays separate from unacknowledged local frames during reconnect. */
export const createTextReplica = (initial: TextReplicaSnapshot) => {
  const writer = initial.recordEditor?.writerId;
  let resume = initial.recordEditor?.resume;
  const family = initial.recordEditor?.family;
  let exposure = initial.recordEditor?.exposure;
  const batches: { count: number; update: Uint8Array }[] = [];
  let sealed = 0;
  if (
    initial.recordEditor &&
    (!writer || !Number.isSafeInteger(writer) || writer < 2 ** 32 || !resume || !family || !exposure)
  )
    throw new Error("Invalid Records text writer");
  const document = new Y.Doc({ gc: false });
  const received = new Y.Doc({ gc: false });
  const hostOrigin = Symbol("native-document-host");
  const frames: Uint8Array[] = [];
  const listeners = new Set<() => void>();
  const seal = () => {
    if (sealed === frames.length) return;
    batches.push({ count: frames.length - sealed, update: Y.mergeUpdates(frames.slice(sealed)) });
    sealed = frames.length;
  };
  let advanced = false;
  if (family)
    received.on("update", () => {
      advanced = true;
    });
  let root: "t" | "content" | undefined;
  const receiveState = (state: Uint8Array) => {
    advanced = false;
    Y.applyUpdate(received, state);
    const incoming = writer === undefined ? "content" : recordTextRoot(received.share);
    if (root && root !== incoming) throw new Error("Records text root changed");
    root = incoming;
    Y.applyUpdate(document, state, hostOrigin);
  };
  receiveState(initial.state);
  if (writer !== undefined) document.clientID = writer;
  const text = document.getText(root!);
  const local = (update: Uint8Array, origin: unknown) => {
    if (origin === hostOrigin) return;
    frames.push(update);
    for (const listener of listeners) listener();
  };
  document.on("update", local);
  const receive = (snapshot: TextReplicaSnapshot) => {
    if (
      snapshot.recordEditor?.writerId !== writer ||
      (writer !== undefined &&
        (!snapshot.recordEditor?.resume ||
          !snapshot.recordEditor.exposure ||
          snapshot.recordEditor.family.body !== family?.body ||
          snapshot.recordEditor.family.mac !== family?.mac ||
          snapshot.seedId !== initial.seedId ||
          snapshot.sourceSeedId !== initial.seedId))
    )
      throw new Error("Text history or admitted writer changed");
    const sameHistory = snapshot.seedId === initial.seedId;
    const source = sameHistory ? snapshot.state : snapshot.sourceState;
    if (source && (sameHistory || snapshot.sourceSeedId === initial.seedId)) {
      receiveState(source);
      if (advanced && snapshot.recordEditor) exposure = snapshot.recordEditor.exposure;
    }
    return sameHistory;
  };
  return {
    document,
    text,
    resume: () => resume,
    seedId: initial.seedId,
    receive,
    receivedState: () => Y.encodeStateAsUpdate(received),
    pending: () => frames.length > 0,
    draftBasis() {
      if (!family || !resume || !exposure) return;
      // Preserve the exact parent sequence even if more text arrives before submission.
      seal();
      return { family, resume, recordDraft: { exposure, pendingBatches: batches.length } };
    },
    capture() {
      // A retry must identify exactly the same bytes even if typing continued after a lost reply.

      if (!frames.length) return { count: 0, update: undefined };
      if (writer === undefined) return { count: frames.length, update: Y.mergeUpdates(frames) };
      if (!batches.length) seal();
      return batches[0]!;
    },
    acknowledge(count: number, snapshot: TextReplicaSnapshot) {
      if (writer !== undefined && count && (count !== batches[0]?.count || resume === snapshot.recordEditor?.resume))
        throw new Error("Missing Records text acknowledgement");
      const sameHistory = receive(snapshot);
      if (count) {
        frames.splice(0, count);
        if (writer !== undefined) {
          batches.shift();
          sealed -= count;
        }
        resume = snapshot.recordEditor?.resume;
      }
      return sameHistory;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      document.off("update", local);
      listeners.clear();
      document.destroy();
      received.destroy();
    },
  };
};
