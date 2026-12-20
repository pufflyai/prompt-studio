import * as Y from "yjs";

export interface TextReplicaSnapshot {
  recordEditor?: { writerId: number; resume: string };
  state: Uint8Array;
  seedId: string;
  sourceSeedId: string;
  sourceState?: Uint8Array;
}

/** Received history stays separate from unacknowledged local frames during reconnect. */
export const createTextReplica = (initial: TextReplicaSnapshot) => {
  const writer = initial.recordEditor?.writerId;
  let resume = initial.recordEditor?.resume;
  let batch: { count: number; update: Uint8Array } | undefined;
  if (initial.recordEditor && (!writer || !Number.isSafeInteger(writer) || writer < 2 ** 32 || !resume))
    throw new Error("Invalid Records text writer");
  const document = new Y.Doc({ gc: false });
  const received = new Y.Doc({ gc: false });
  const hostOrigin = Symbol("native-document-host");
  const frames: Uint8Array[] = [];
  const listeners = new Set<() => void>();
  const receiveState = (state: Uint8Array) => {
    Y.applyUpdate(received, state);
    if (writer !== undefined && [...received.share.keys()].some((key) => key !== "t"))
      throw new Error("Unexpected Records text root");
    Y.applyUpdate(document, state, hostOrigin);
  };
  receiveState(initial.state);
  if (writer !== undefined) document.clientID = writer;
  const text = document.getText(writer === undefined ? "content" : "t");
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
          snapshot.seedId !== initial.seedId ||
          snapshot.sourceSeedId !== initial.seedId))
    )
      throw new Error("Text history or admitted writer changed");
    const sameHistory = snapshot.seedId === initial.seedId;
    const source = sameHistory ? snapshot.state : snapshot.sourceState;
    if (source && (sameHistory || snapshot.sourceSeedId === initial.seedId)) {
      receiveState(source);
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
    capture() {
      // A retry must identify exactly the same bytes even if typing continued after a lost reply.
      if (batch) return batch;
      if (!frames.length) return { count: 0, update: undefined };
      const captured = { count: frames.length, update: Y.mergeUpdates(frames) };
      if (writer !== undefined) batch = captured;
      return captured;
    },
    acknowledge(count: number, snapshot: TextReplicaSnapshot) {
      if (writer !== undefined && count && (count !== batch?.count || resume === snapshot.recordEditor?.resume))
        throw new Error("Missing Records text acknowledgement");
      const sameHistory = receive(snapshot);
      if (count) {
        frames.splice(0, count);
        batch = undefined;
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
