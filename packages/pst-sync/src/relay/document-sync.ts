import type { ReadResult, StateInfo, StoredUpdate } from "pst-sync-contracts";
import * as Y from "yjs";
import { openState, openSummary, openUpdate, sealState, sealUpdate } from "../encryption";
import { checkSummary, cloneDocument, decodeBytes, encodeBytes, isEmptyDocument, missingUpdate } from "../shared";
import {
  downloadDocumentBlobs,
  hasDocumentAssets,
  prepareDocumentBlobs,
  uploadDocumentBlobs,
  validateDocumentBlobs,
} from "./document-blobs";
import { type DocumentSyncInput, DocumentUpdateTooLarge, type SyncFailure } from "./document-sync-types";
import { createBridgeDownload } from "./project-upgrade";
import { retainNativeSource, withSourceRecovery } from "./source-recovery";

export const latestStateLimits = { bytes: 1_048_576, updates: 1_000 };
const hasExternalBytes = (input: DocumentSyncInput, document: Y.Doc) =>
  !!input.references || hasDocumentAssets(document);

const replaceRelayDocument = async (
  input: Pick<DocumentSyncInput, "space" | "documentId" | "relay">,
  document: Y.Doc,
  baseStateId: string | null,
  through: number,
  blobIds: string[],
) => {
  const state = await sealState(input.space, input.documentId, {
    baseStateId,
    through,
    state: Y.encodeStateAsUpdate(document),
    summary: Y.encodeStateVector(document),
    blobIds,
  });
  return (await input.relay.replace(state)) ? state.stateId : undefined;
};

const acknowledgeDocument = (input: Pick<DocumentSyncInput, "store" | "owner">, remote: Y.Doc) =>
  input.store.transaction(input.owner, async ({ document, revision }) =>
    missingUpdate(document, remote) ? undefined : revision,
  );

const pendingChanges = (input: DocumentSyncInput, remote: Y.Doc, acknowledgedRevision: number, writable: boolean) => {
  const { store, owner, trackReadOnlyChanges } = input;
  if (!writable) {
    if (!trackReadOnlyChanges) return false;
    if (typeof trackReadOnlyChanges === "function") {
      return store.transaction(owner, async ({ document }) => trackReadOnlyChanges(document, remote));
    }
  }
  return store.revision
    ? store.revision(owner).then((revision) => revision !== acknowledgedRevision)
    : store.transaction(owner, async ({ document }) => !!missingUpdate(document, remote));
};

const readOnlyContentAvailable = async (
  { store, owner }: DocumentSyncInput,
  remote: Y.Doc,
  merge: () => Promise<Y.Doc | null>,
) => {
  // A directory can announce a text file before the writer publishes its initial history.
  if (store.initialHistory && isEmptyDocument(remote))
    return store.transaction(owner, async ({ document }) => !isEmptyDocument(document));
  const merged = await merge();
  merged?.destroy();
  // Adopting independent histories needs a writer. Until then the remote text has not been applied.
  return merged !== null;
};

const canWrite = async (input: DocumentSyncInput, upgraded: boolean) =>
  !upgraded && ((await input.canWrite?.()) ?? true);

const hasMissingDependencies = (remote: Y.Doc) => !!(remote.store.pendingDs || remote.store.pendingStructs);

const liveCheckpoint = ({ checkpoint }: DocumentSyncInput) => {
  let previous: { stateId: string | null; after: number } | undefined;
  return async (remote: Y.Doc, stateId: string | null, after: number, downloaded: boolean) => {
    if (!checkpoint || !downloaded || (!stateId && !after)) return;
    if (previous?.stateId === stateId && previous.after === after) return;
    await checkpoint(after, Y.encodeStateAsUpdate(remote));
    previous = { stateId, after };
  };
};

const quarantineOnce = (input: DocumentSyncInput, markIncomplete: () => void) => {
  const rejected = new Set<string>();
  return async (failure: SyncFailure) => {
    markIncomplete();
    if (rejected.has(failure.id)) return;
    await input.quarantine(failure);
    rejected.add(failure.id);
  };
};

export const createDocumentSync = (input: DocumentSyncInput) => {
  const { owner, store, space, documentId, relay } = input;
  const limits = input.limits ?? latestStateLimits;
  let remote = new Y.Doc();
  let stateId: string | null = null;
  let through = 0;
  let after = 0;
  let bytes = 0;
  let updates = 0;
  let incomplete = false;
  const historyComplete = () => !incomplete && !hasMissingDependencies(remote);
  let downloaded = false;
  let writable = true;
  let acknowledgedRevision = 0;
  const quarantine = quarantineOnce(input, () => {
    incomplete = true;
  });
  const loadState = async (state: StateInfo) => {
    downloaded = false;
    let next = new Y.Doc();
    const payload = await relay.state(state);
    try {
      Y.applyUpdate(next, await openState(space, documentId, state, payload));
      checkSummary(next, await openSummary(space, documentId, state));
      validateDocumentBlobs(next, input.references);
      await store.initialHistory?.validate(next);
      incomplete = false;
    } catch {
      next.destroy();
      next = new Y.Doc();
      await quarantine({ kind: "state", id: state.stateId, envelope: { ...state, payload: encodeBytes(payload) } });
    }
    remote.destroy();
    remote = next;
    stateId = state.stateId;
    through = state.through;
    after = through;
    bytes = 0;
    updates = 0;
  };
  const applyUpdate = async (update: StoredUpdate) => {
    downloaded = false;
    const next = cloneDocument(remote);
    try {
      Y.applyUpdate(next, await openUpdate(space, documentId, update));
      validateDocumentBlobs(next, input.references);
      await store.initialHistory?.validate(next);
    } catch {
      next.destroy();
      await quarantine({ kind: "update", id: update.updateId, envelope: update });
      after = update.sequence;
      return;
    }
    remote.destroy();
    remote = next;
    after = update.sequence;
    bytes += decodeBytes(update.payload).length;
    updates++;
  };
  const readUpdates = async (result: ReadResult) => {
    if (result.status === "state-required") throw new Error("Relay is missing updates after its latest state");
    for (const update of result.updates) {
      if (update.sequence <= after) continue;
      if (update.sequence !== after + 1) throw new Error("Relay update sequence has a gap");
      await applyUpdate(update);
    }
    if (result.more) return false;
    if (after < result.lastSequence) throw new Error("Relay did not return every update");
    return true;
  };
  const read = async (readOnly = false) => {
    while (true) {
      const result = await relay.read(after);
      if (result.state && result.state.stateId !== stateId) {
        // This page used the old cursor. A concurrent state can be behind it; start at its boundary.
        await loadState(result.state);
        continue;
      }
      if (await readUpdates(result)) return result.lastSequence;
      // A later page may introduce an incomplete state ahead of this cursor. Keep the edits we
      // already received in the local owner before replacing the relay replica with that state.
      if (!readOnly && (!store.initialHistory || stateId)) {
        const local = await mergeLocal();
        local?.destroy();
      }
    }
  };
  const mergeLocal = async () => {
    await downloadDocumentBlobs(input, remote);
    if (store.initialHistory) return store.initialHistory.merge(owner, remote);
    return store.transaction(owner, async ({ document }) => {
      Y.applyUpdate(document, Y.encodeStateAsUpdate(remote));
      return cloneDocument(document);
    });
  };
  const replace = async (document: Y.Doc, blobIds: string[]) => {
    // A large local diff uses the state channel too. Keep rejected updates in the tail rather than
    // claiming to cover them, so publishing healthy local data never deletes unreadable envelopes.
    const covered = incomplete ? through : after;
    const publishedStateId = await replaceRelayDocument(input, document, stateId, covered, blobIds);
    if (!publishedStateId) return false;
    const next = cloneDocument(document);
    remote.destroy();
    remote = next;
    stateId = publishedStateId;
    through = covered;
    if (!incomplete) {
      bytes = 0;
      updates = 0;
    }
    return true;
  };
  const sendUpdate = async (local: Y.Doc, update: Uint8Array) => {
    const blobIds = await uploadDocumentBlobs(input, local);
    try {
      await relay.update(await sealUpdate(space, documentId, update, blobIds));
    } catch (error) {
      if (!(error instanceof DocumentUpdateTooLarge)) throw error;
      await replace(local, blobIds);
    }
  };
  const foundInitialHistory = async () => {
    if (!store.initialHistory || stateId) return "ready";
    // A null state can still have a tail. Found that received history before
    // adopting it; otherwise a CAS loser could already have changed local seeds.
    const initial = after
      ? cloneDocument(remote)
      : await store.transaction(owner, async ({ document }) => cloneDocument(document));
    try {
      if (isEmptyDocument(initial)) return "waiting";
      await store.initialHistory.validate(initial);
      await prepareDocumentBlobs(input, initial);
      const blobIds = await uploadDocumentBlobs(input, initial);
      await replace(initial, blobIds);
      return "retry";
    } finally {
      initial.destroy();
    }
  };
  const compact = async () => {
    if (!historyComplete() || after <= through || (bytes <= limits.bytes && updates <= limits.updates)) return true;
    const blobIds = await uploadDocumentBlobs(input, remote);
    return replace(remote, blobIds);
  };
  const publishAdoption = async () => {
    const candidate = await store.initialHistory?.prepare(owner, remote);
    if (!candidate) return false;
    try {
      await prepareDocumentBlobs(input, candidate);
      const blobIds = await uploadDocumentBlobs(input, candidate);
      await replace(candidate, blobIds);
      return true;
    } finally {
      candidate.destroy();
    }
  };
  const prepareLocalHistory = async () => {
    if (store.initialHistory && incomplete) return "waiting";
    const initial = await foundInitialHistory();
    if (initial !== "ready") return initial;
    if (await publishAdoption()) return "retry";
    return "ready";
  };
  const unchanged = async () =>
    downloaded &&
    store.revision &&
    (await store.revision(owner)) === acknowledgedRevision &&
    !hasExternalBytes(input, remote);
  const synchronizeLocal = async () => {
    const initialHistory = await prepareLocalHistory();
    if (initialHistory === "waiting") return true;
    if (initialHistory === "retry") return false;
    downloaded = false;
    const local = await mergeLocal();
    if (!local) return false;
    try {
      await prepareDocumentBlobs(input, local);
      const update = missingUpdate(local, remote);
      if (update) {
        await sendUpdate(local, update);
        // Do not jump to our receipt's sequence: another device may have written just before it.
        return false;
      }
      if (!(await compact())) return false;
      downloaded = historyComplete();
      if (downloaded) await acknowledge();
      return true;
    } finally {
      local.destroy();
    }
  };
  const checkpoint = liveCheckpoint(input);
  const bridge = createBridgeDownload(relay, async (upgraded) => {
    writable = await canWrite(input, upgraded);
    if (!writable) {
      const head = await read();
      downloaded = (await readOnlyContentAvailable(input, remote, mergeLocal)) && historyComplete();
      if (input.trackReadOnlyChanges === true && historyComplete()) await acknowledge();
      if (!downloaded || head !== after) return;
      if (upgraded) return relay.bridge?.complete(head);
      return checkpoint(remote, stateId, after, downloaded);
    }
    while (true) {
      await read();
      if ((await unchanged()) || (await synchronizeLocal())) return checkpoint(remote, stateId, after, downloaded);
    }
  });
  const acknowledge = async () => {
    if (store.revision) acknowledgedRevision = (await acknowledgeDocument(input, remote)) ?? acknowledgedRevision;
  };
  return {
    /** Format upgrades read the old stream without publishing into it. */
    async download() {
      await read(true);
      if (!historyComplete()) throw new Error("Cannot import an incomplete relay document");
      return cloneDocument(remote);
    },
    synchronize: () => withSourceRecovery(bridge.synchronize, () => retainNativeSource(input, remote, quarantine)),
    // Compare against the relay replica, including delete-only edits. A durable local
    // transaction after synchronization must immediately stop reporting synced.
    status: async () => {
      const pending = bridge.upgraded()
        ? await store.transaction(owner, async ({ document }) => !!missingUpdate(document, remote))
        : await pendingChanges(input, remote, acknowledgedRevision, writable);
      return { downloaded, pending, needsAttention: !historyComplete() || bridge.upgraded() };
    },
    close: () => remote.destroy(),
  };
};
