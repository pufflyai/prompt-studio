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

type TextAccess = Pick<TextWireSnapshot, "editable" | "accessVersion">;

const sessionReplica = (
  snapshot: TextWireSnapshot,
  receive: ReturnType<typeof createTextReceiveHandlers>,
  editableChanged: (snapshot: TextAccess) => boolean,
) => createTextEditingReplica(decodeTextSnapshot(snapshot), receive.run, editableChanged);

const bufferMemberEvents = (host: GuestHost, memberId: string) => {
  const early: TextEditingEvent[] = [];
  let receive: ((event: TextEditingEvent) => void) | undefined;
  const stop = host.onEvent("editing.text", (value) => {
    const event = value as TextEditingEvent;
    if (event.type !== "prepareClose" && event.memberId !== memberId) return;
    if (receive) receive(event);
    else early.push(event);
  });
  return {
    stop,
    start(listener: (event: TextEditingEvent) => void) {
      receive = listener;
      for (const event of early.splice(0)) listener(event);
    },
  };
};

const initialSnapshot = (replica: ReturnType<typeof sessionReplica>, editable: boolean) => ({
  version: 0,
  historyId: replica.seedId,
  text: replica.document.getText("content"),
  editable,
  closing: false,
  pending: false,
  connected: true,
  participants: [],
});

// Events and request replies travel independently. Apply text and permission changes in their own order.
const orderAccessByGrant = (version = 0) => ({
  resolve<T extends TextAccess>(snapshot: T, editable: boolean) {
    return snapshot.accessVersion !== undefined && snapshot.accessVersion < version
      ? { ...snapshot, editable }
      : snapshot;
  },
  // A renderer can refuse ingress. Advance only after its synchronous drain succeeds.
  accept(snapshot: TextWireSnapshot) {
    if (snapshot.accessVersion === undefined || snapshot.accessVersion <= version) return false;
    version = snapshot.accessVersion;
    return true;
  },
});

const admitSession = async (host: GuestHost, memberId: string, input: TextOpenInput, stop: () => void) => {
  try {
    return await host.call("editing.text", { operation: "open", memberId, input });
  } catch (error) {
    stop();
    throw error;
  }
};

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
  const opened = admitted ?? (await admitSession(host, memberId, input, events.stop));
  input = { grant: opened.grant };
  const generation = opened.snapshot.generation;
  let handle = opened.handle;
  let orderedAccess = orderAccessByGrant(opened.snapshot.accessVersion);
  const editableChanged = (snapshot: TextAccess) =>
    orderedAccess.resolve(snapshot, state.editable).editable !== state.editable;
  let replica = sessionReplica(opened.snapshot, receiveHandlers, editableChanged);
  const fences = createTextEditingFences(opened.snapshot.revision);
  const frameTickets: number[] = [];
  let revision = opened.snapshot.revision;
  let writing: Promise<void> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let canonicalSeed = opened.snapshot.seedId;
  const generationFence = createTextGenerationFence(generation);
  let state: TextEditingSnapshot = initialSnapshot(replica, opened.snapshot.editable);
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
  const receiveAccess = (snapshot: TextWireSnapshot) => {
    const changed = snapshot.accessVersion !== undefined && snapshot.editable !== state.editable;
    if (changed) receiveHandlers.run({ textChanged: false, historyChanged: false, editableChanged: true });
    const fresh = orderedAccess.accept(snapshot);
    if (fresh && snapshot.editable && state.error?.code === "source_read_only") {
      publish({ editable: true, connected: true, error: undefined });
      if (replica.pending()) drive();
    } else if (changed) publish({ editable: snapshot.editable });
  };
  const receive = (incoming: TextWireSnapshot) => {
    if (!generationFence.accept(incoming, failed)) return;
    const snapshot = orderedAccess.resolve(incoming, state.editable);
    if (snapshot.revision < revision) return receiveAccess(snapshot);
    const same = replica.receive(decodeTextSnapshot(snapshot));
    revision = snapshot.revision;
    canonicalSeed = snapshot.seedId;
    orderedAccess.accept(snapshot);
    publish({ editable: snapshot.editable, connected: true, error: undefined });
    if (!same) drive();
  };
  const install = (incoming: TextWireSnapshot) => {
    if (!generationFence.accept(incoming, failed)) return;
    if (replica.pending() || incoming.revision < revision || incoming.seedId !== canonicalSeed) return;
    const snapshot = orderedAccess.resolve(incoming, state.editable);
    revision = snapshot.revision;
    canonicalSeed = snapshot.seedId;
    const previous = replica;
    stopLocal();
    replica = sessionReplica(snapshot, receiveHandlers, editableChanged);
    stopLocal = replica.subscribe(localChanged);
    orderedAccess.accept(snapshot);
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
      if (next !== handle) orderedAccess = orderAccessByGrant();
      handle = next;
    },
    snapshot: () => state,
    canonicalSeed: () => canonicalSeed,
    receive,
    install,
    closed: () => lifecycle.closed(),
  });
  function drive() {
    if (lifecycle.closed() || writing || blocked()) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    writing = Promise.resolve()
      .then(pump)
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
  const operations = createTextEditingOperations({
    host,
    handle: () => handle,
    closed: () => lifecycle.closed() || lifecycle.closing(),
    flush: async () => {
      const prefix = fences.prefix();
      await lifecycle.retryDrafts();
      return flushPrefix(prefix);
    },
    projectionFailed: () => state.error?.code === "projection_failed",
    settle: async () => {
      await writing;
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
      const prefix = fences.prefix();
      await lifecycle.retryDrafts();
      await flushPrefix(prefix);
    },
    ...operations,
    close: lifecycle.close,
  } satisfies TextEditingSession;
};
