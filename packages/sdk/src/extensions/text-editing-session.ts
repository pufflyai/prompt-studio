import type {
  TextEditingEvent,
  TextEditingOpened,
  TextOpenInput,
  TextWireSnapshot,
} from "pst-api-contracts/extension-kernel";
import * as Y from "yjs";
import type { GuestHost } from "./guest-host";
import {
  assertTextEditingWrite,
  createTextGenerationFence,
  decodeTextSnapshot,
  textEditingBlocked,
  textEditingError,
  textEditingFailure,
} from "./text-editing-codec";
import { createTextEditingReceiver } from "./text-editing-events";
import { createTextEditingLifecycle } from "./text-editing-lifecycle";
import { createTextEditingFences } from "./text-editing-queue";
import { createTextEditingReplica, createTextReceiveHandlers } from "./text-editing-replica";
import { createTextEditingOperations, createTextEditingPump } from "./text-editing-transport";
import type { TextEditingSession, TextEditingSnapshot } from "./text-editing-types";

const sessionReplica = (
  snapshot: TextWireSnapshot,
  receive: ReturnType<typeof createTextReceiveHandlers>,
  editable: () => boolean,
) => createTextEditingReplica(decodeTextSnapshot(snapshot), receive.run, editable);

const bufferMemberEvents = (host: GuestHost, memberId: string) => {
  const early: TextEditingEvent[] = [];
  let receive: ((event: TextEditingEvent) => void) | undefined;
  const stop = host.onEvent("editing.text", (value) => {
    const event = value as TextEditingEvent;
    if (event.type !== "prepareClose" && event.memberId !== memberId) return;
    if (receive) receive(event);
    else early.push(event);
  });
  const start = (listener: (event: TextEditingEvent) => void) => {
    receive = listener;
    for (const event of early.splice(0)) listener(event);
  };
  return {
    stop,
    start,
    async recover(rejoin: () => Promise<void>) {
      // The new channel can publish a snapshot before its open reply installs
      // the new handle. Use the same event buffer as initial admission.
      const listener = receive;
      receive = undefined;
      try {
        await rejoin();
      } finally {
        if (listener) start(listener);
      }
    },
  };
};

const initialSnapshot = (opened: TextEditingOpened, replica: ReturnType<typeof sessionReplica>) => ({
  version: 0,
  historyId: replica.seedId,
  text: replica.document.getText("content"),
  editable: opened.snapshot.editable,
  closing: false,
  pending: false,
  connected: true,
  participants: [],
});

export const openTextEditingSession = async (
  host: GuestHost,
  input: TextOpenInput,
  memberId: string,
  admitted?: TextEditingOpened,
) => {
  const origin = {};
  const listeners = new Set<() => void>();
  const receiveHandlers = createTextReceiveHandlers();
  const events = bufferMemberEvents(host, memberId);
  const opened =
    admitted ??
    (await host.call("editing.text", { operation: "open", memberId, input }).catch((error) => {
      events.stop();
      throw error;
    }));
  input = { grant: opened.grant };
  const generation = opened.snapshot.generation;
  let handle = opened.handle;
  let replica = sessionReplica(opened.snapshot, receiveHandlers, () => state.editable);
  const fences = createTextEditingFences(opened.snapshot.revision);
  const frameTickets: number[] = [];
  let revision = opened.snapshot.revision;
  let writing: Promise<void> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let canonicalSeed = opened.snapshot.seedId;
  const generationFence = createTextGenerationFence(generation);
  let state: TextEditingSnapshot = initialSnapshot(opened, replica);
  const blocked = () => textEditingBlocked(state.error);
  const publish = (patch: Partial<TextEditingSnapshot> = {}) => {
    state = {
      ...state,
      ...patch,
      version: state.version + 1,
      text: replica.document.getText("content"),
      historyId: replica.seedId,
      pending: fences.pending(),
      closing: lifecycle.closing(),
    };
    for (const listener of listeners) listener();
  };
  const failed = (error: unknown) => {
    const failure = textEditingError(error);
    if (failure.code === "source_retired" || failure.code === "recovery_required") generationFence.retire();
    fences.fail(error);
    publish({ error: failure, connected: false });
    if (failure.retryable && !lifecycle.closed() && !retryTimer)
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void operations.retry().catch(() => {});
      }, 1000);
  };
  const localChanged = () => {
    frameTickets.push(fences.author());
    publish();
    if (!state.editable) {
      failed(textEditingFailure("source_read_only", "The text source is read only"));
      return;
    }
    drive();
  };
  let stopLocal = replica.subscribe(localChanged);
  const receive = (snapshot: TextWireSnapshot) => {
    if (!generationFence.accept(snapshot, failed)) return;
    if (snapshot.revision < revision) return;
    const same = replica.receive(decodeTextSnapshot(snapshot));
    revision = snapshot.revision;
    canonicalSeed = snapshot.seedId;
    publish({ editable: snapshot.editable, connected: true, error: undefined });
    if (!same) drive();
  };
  const install = (snapshot: TextWireSnapshot) => {
    if (!generationFence.accept(snapshot, failed)) return;
    if (replica.pending() || snapshot.revision < revision || snapshot.seedId !== canonicalSeed) return;
    revision = snapshot.revision;
    canonicalSeed = snapshot.seedId;
    const previous = replica;
    stopLocal();
    replica = sessionReplica(snapshot, receiveHandlers, () => state.editable);
    stopLocal = replica.subscribe(localChanged);
    publish({ participants: [], editable: snapshot.editable, error: undefined, connected: true });
    previous.dispose();
  };
  const pump = createTextEditingPump({
    host,
    memberId,
    source: input,
    sourceIdentity: opened.sourceIdentity,
    generation,
    replica: () => replica,
    fences,
    tickets: frameTickets,
    handle: () => handle,
    setHandle: (next) => {
      handle = next;
    },
    snapshot: () => state,
    canonicalSeed: () => canonicalSeed,
    receive,
    install,
    closed: () => lifecycle.closed(),
  });
  let needsRecovery = false;
  const recover = async () => {
    await events.recover(pump.recoverConnection);
    needsRecovery = false;
  };
  function drive(retry = false) {
    if (lifecycle.closed() || writing || (blocked() && !retry)) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    writing = Promise.resolve()
      .then(needsRecovery ? recover : pump.submit)
      .catch(failed)
      .finally(() => {
        writing = undefined;
        if (!lifecycle.closed() && !state.error && replica.pending()) drive();
      });
  }
  const flushPrefix = (prefix: number) => {
    if (lifecycle.closed()) return Promise.reject(textEditingFailure("session_closed", "This text session is closed"));
    if (blocked() && !fences.settled(prefix)) return Promise.reject(state.error);
    const fence = fences.through(prefix);
    drive();
    return fence;
  };
  const lifecycle = createTextEditingLifecycle({
    host,
    source: input,
    sourceIdentity: opened.sourceIdentity,
    generation,
    fences,
    sourceState: () => Y.encodeStateAsUpdate(replica.document),
    flush: flushPrefix,
    receive,
    publish,
    failed,
    assertWrite: () => {
      if (!state.editable) throw textEditingFailure("source_read_only", "The text source is read only");
      if (blocked()) throw state.error;
    },
    dispose: async () => {
      await writing;
      await host.call("editing.text", { operation: "close", handle });
      clearTimeout(retryTimer);
      events.stop();
      stopLocal();
      replica.dispose();
      listeners.clear();
      receiveHandlers.clear();
    },
  });
  const receiveEvent = createTextEditingReceiver({
    host,
    memberId,
    handle: () => handle,
    closed: lifecycle.closed,
    prepareClose: lifecycle.prepareClose,
    cancelClose: lifecycle.cancelClose,
    receive,
    failed,
    publish,
  });
  events.start(receiveEvent);
  const flush = async () => {
    const prefix = fences.prefix();
    await lifecycle.retryDrafts();
    return flushPrefix(prefix);
  };
  const operations = createTextEditingOperations({
    host,
    handle: () => handle,
    closed: () => lifecycle.closed() || lifecycle.closing(),
    flush,
    projectionFailed: () => state.error?.code === "projection_failed",
    settle: async () => {
      await writing;
      if (lifecycle.closed() || lifecycle.closing() || !state.pending) return;
      if (state.error?.code === "session_closed") needsRecovery = true;
      if (!needsRecovery) return;
      // Frozen child drafts need a live parent grant even without parent frames.
      drive(state.error?.code === "session_closed");
      await writing;
      if (state.error) throw state.error;
    },
    publish,
    failed,
  });
  return {
    origin,
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    transact(change) {
      assertTextEditingWrite(state, lifecycle.closed() || lifecycle.closing());
      replica.document.transact(() => change(replica.document.getText("content")), origin);
    },
    createDraft: lifecycle.createDraft,
    beforeReceive: receiveHandlers.add,
    beforeClose: lifecycle.beforeClose,
    async flush() {
      await flush();
    },
    ...operations,
    close: lifecycle.close,
  } satisfies TextEditingSession;
};
