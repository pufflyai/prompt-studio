import { type SyncSpace, sealBlob, sealUpdate } from "pst-sync/encryption";
import {
  createDocumentRelay,
  createDocumentRelayConnection,
  DocumentBlobsMissing,
  type DocumentRelay,
  type LiveConnection,
} from "pst-sync/relay";
import { inlineUpdateMaxBytes, type StateInfo, type StoredUpdate } from "pst-sync-contracts";
import type { Orderer, Replica, Save } from "pstdio-records";
import { flatBlobIds } from "./asset-pages";
import type { RecordsAssetTransport } from "./asset-types";
import { batchAssetUses, validateAssetDescriptors } from "./asset-wire";
import { compactionDelay } from "./compaction-delay";
import { prepareConvertedSpace } from "./cutover";
import { publishLatestState } from "./latest-state";
import { withObjectSlot } from "./object-requests";
import { applyInlineUpdate, readRemote } from "./remote-reader";
import { encode } from "./wire";

export interface RelayTransportOptions {
  origin: string;
  space: SyncSpace;
  access: () => Promise<{ token: string; expiresAt: string }>;
  signal?: AbortSignal;
  /** Shared project connection. The host supplies the same connection to both spaces. */
  live?: LiveConnection;
  compact?: boolean;
  onError?: (error: unknown) => void;
  assets?: RecordsAssetTransport;
  onStatusChange?: () => void;
}

/** Durable pending batches feed one relay-ordered stream per project space. */
export class RelayTransport implements Orderer {
  private connection?: ReturnType<typeof createDocumentRelayConnection>;
  private controller = new AbortController();
  private documentId = "";
  private latest: StateInfo | null = null;
  private relay?: DocumentRelay;
  private currentSignal = this.controller.signal;
  private queued = Promise.resolve();
  private compaction?: ReturnType<typeof setTimeout>;
  private connecting?: Promise<void>;
  private firstDownloaded = false;
  private waiting?: { id: string; snapshot: string };

  constructor(
    readonly replica: Replica,
    readonly options: RelayTransportOptions,
  ) {
    replica.online = false;
    replica.orderer = this;
  }

  connect() {
    if (this.connecting) return this.connecting;
    this.connecting = this.start();
    return this.connecting;
  }

  private async start() {
    this.controller = new AbortController();
    const signal = this.options.signal
      ? AbortSignal.any([this.controller.signal, this.options.signal])
      : this.controller.signal;
    this.documentId = await this.options.space.documentId("records-v2");
    signal.throwIfAborted();
    this.connection = createDocumentRelayConnection({
      origin: this.options.origin,
      projectId: this.options.space.projectId,
      access: this.options.access,
      signal,
      live: this.options.live,
      liveProtocolVersion: 3,
      onError: this.options.onError,
      onStatusChange: this.options.onStatusChange,
      onDisconnect: () => {
        this.waiting = undefined;
        this.replica.online = false;
      },
      acceptsChange: (event) =>
        event.spaceOwner === this.options.space.spaceOwner && event.documentId === this.documentId,
      synchronizeChanged: (change, attemptSignal) => {
        const update = "update" in change ? change.update : undefined;
        // Metadata queues freely; retain at most one optional body in the owner's targeted work.
        const inline =
          !this.connection?.status().busy &&
          update &&
          Buffer.byteLength(update.payload, "base64") <= inlineUpdateMaxBytes
            ? update
            : undefined;
        return this.noticeHead({ lastSequence: change.lastSequence, stateId: change.stateId }, attemptSignal, inline);
      },
      synchronize: (attemptSignal, subscribe) => {
        subscribe(this.options.space.spaceOwner, this.documentId);
        this.currentSignal = attemptSignal;
        this.relay = createDocumentRelay({
          origin: this.options.origin,
          space: this.options.space,
          documentId: this.documentId,
          token: async () => (await this.options.access()).token,
          signal: attemptSignal,
          protocolVersion: 2,
          documentFormat: 2,
        });
        return this.enqueue(() => this.cycle());
      },
    });
    await this.connection.resume();
  }

  private enqueue<T>(work: () => Promise<T>) {
    const result = this.queued.then(work);
    this.queued = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private noticeHead(
    head: { lastSequence: number; stateId: string | null },
    signal: AbortSignal,
    update?: StoredUpdate,
  ) {
    return this.enqueue(async () => {
      signal.throwIfAborted();
      await this.replica.store.durable();
      signal.throwIfAborted();
      const meta = this.replica.meta();
      const ready = !meta.legacy && this.replica.online && meta.joined && !meta.quarantined.length;
      if (
        ready &&
        update &&
        signal === this.currentSignal &&
        head.stateId === meta.relayStateId &&
        head.stateId === (this.latest?.stateId ?? null) &&
        update.sequence === head.lastSequence &&
        update.sequence === meta.appliedSeq + 1
      ) {
        const bytes = await applyInlineUpdate(this.stateInput(), update);
        if (bytes !== undefined) {
          this.maybeCompact();
          return true;
        }
      }
      // Admission's 0/null marker is unknown, even when the previous HTTP read found an empty stream.
      return (
        (head.lastSequence > 0 || head.stateId !== null) &&
        ready &&
        meta.appliedSeq === head.lastSequence &&
        meta.relayStateId === head.stateId
      );
    });
  }

  // The actual saves are read from the durable queue, never from transient push arguments.
  push(_counter: number, _saves: Save[]) {
    this.connection?.wake();
  }

  private stateInput() {
    if (!this.relay) throw new Error("Records relay is not connected");
    return {
      replica: this.replica,
      relay: this.relay,
      origin: this.options.origin,
      space: this.options.space,
      documentId: this.documentId,
      signal: this.currentSignal,
      assets: this.options.assets,
    };
  }

  private async pull() {
    const result = await readRemote(this.stateInput(), this.options.onError);
    this.latest = result.state;
    if (!this.replica.meta().quarantined.length) this.firstDownloaded = true;
  }

  status() {
    const state = this.connection?.status();
    const meta = this.replica.meta();
    const incomplete = !!meta.legacy || meta.quarantined.length > 0;
    return {
      firstDownloaded: this.firstDownloaded,
      downloaded: this.firstDownloaded && !incomplete,
      pending: this.replica.pendingCount() > 0,
      pendingItems: this.replica.pendingCount(),
      needsAttention: incomplete,
      ...(this.waiting && { continuationId: this.waiting.id }),
      connected: state?.connected ?? false,
      busy: state?.busy ?? false,
    };
  }

  private async upload(counter: number, saves: Save[]) {
    const relay = this.stateInput().relay;
    const uses = batchAssetUses(saves);
    if (uses.length && !this.options.assets) throw new Error("Records asset transport is unavailable");
    const assets = uses.length
      ? validateAssetDescriptors(uses, await this.options.assets!.prepare(uses, "resume", this.currentSignal))
      : [];
    let bytes = encode({ device: this.replica.device, counter, saves, ...(assets.length && { assets }) });
    const blobIds = assets.map((reference) => reference.blobId);
    // Keep the existing relay's 1 MiB update bound while preserving a whole 4 MiB atomic save.
    if (bytes.length > 900 * 1024) {
      const blob = await sealBlob(this.options.space, bytes);
      await withObjectSlot(this.options.origin, this.currentSignal, () => relay.blobs!.put(blob.blobId, blob.bytes));
      blobIds.push(blob.blobId);
      bytes = encode({ blobId: blob.blobId });
    }
    const updateId = await this.options.space.documentId(
      JSON.stringify(["records-v2-batch", this.replica.device, counter]),
    );
    try {
      await relay.update(await sealUpdate(this.options.space, this.documentId, bytes, flatBlobIds(blobIds), updateId));
    } catch (error) {
      if (error instanceof DocumentBlobsMissing) await this.options.assets?.missing(error.blobIds);
      throw error;
    }
  }

  async continueFromThisDevice(id: string) {
    const choice = this.waiting;
    const signal = this.currentSignal;
    if (!choice || choice.id !== id || this.currentSignal.aborted) throw new Error("Cutover decision expired");
    this.waiting = undefined;
    await this.enqueue(async () => {
      if (signal.aborted || this.currentSignal !== signal) throw new Error("Cutover decision expired");
      await this.cycle(choice.snapshot);
      if (this.replica.meta().legacy) throw new Error("Cutover decision expired");
    });
  }

  private async cycle(approved?: string) {
    await this.replica.store.durable();
    this.replica.online = false;
    if (this.replica.meta().legacy) {
      let next: typeof this.waiting;
      const ready = await prepareConvertedSpace(
        this.stateInput(),
        async () => (await this.options.access()).token,
        (snapshot) => {
          if (approved === snapshot) return true;
          next = this.waiting?.snapshot === snapshot ? this.waiting : { id: crypto.randomUUID(), snapshot };
          return false;
        },
      );
      this.currentSignal.throwIfAborted();
      this.waiting = next;
      if (!ready) return;
    }
    await this.pull();
    let uploaded = false;
    await drainPending(this.replica, async (counter, saves) => {
      await this.upload(counter, saves);
      uploaded = true;
      await this.pull();
    });
    this.maybeCompact(uploaded);
  }

  private maybeCompact(uploaded = false) {
    const meta = this.replica.meta();
    if (
      this.options.compact !== false &&
      !meta.quarantined.length &&
      !this.compaction &&
      meta.appliedSeq > (this.latest?.through ?? 0) &&
      (meta.appliedSeq - (this.latest?.through ?? 0) >= 1000 || meta.tailBytes >= 1024 * 1024)
    ) {
      this.compaction = setTimeout(
        () => {
          this.compaction = undefined;
          void this.buildLatestState().catch(this.options.onError ?? (() => {}));
        },
        compactionDelay(uploaded, Math.random()),
      );
    }
  }

  async synchronize() {
    await this.connect();
    await this.connection!.resume();
  }

  async buildLatestState() {
    await this.connect();
    if (this.replica.meta().legacy) return false;
    let result = false;
    await this.enqueue(async () => {
      await this.pull();
      result = await publishLatestState(this.stateInput(), this.latest?.stateId ?? null);
    });
    return result;
  }

  async disconnect() {
    clearTimeout(this.compaction);
    this.compaction = undefined;
    this.replica.online = false;
    this.waiting = undefined;
    this.controller.abort();
    await this.connection?.done;
    await this.queued;
    this.connection = undefined;
    this.connecting = undefined;
    this.relay = undefined;
  }
}

export const drainPending = async (
  replica: Replica,
  sendAndPull: (counter: number, saves: Save[]) => Promise<void>,
) => {
  replica.online = !replica.meta().quarantined.length;
  if (!replica.online) return;
  replica.flush();
  await replica.store.durable();
  // Each pull can discover a new gap even when it confirmed the last upload.
  while (!replica.meta().quarantined.length) {
    const pending = replica.store.pending().filter((entry) => entry.batch !== null);
    if (!pending.length) break;
    const counter = Math.min(...pending.map((entry) => entry.batch!));
    const saves = pending.filter((entry) => entry.batch === counter).map((entry) => entry.save);
    await sendAndPull(counter, saves);
    // A duplicate receipt cannot repair a quarantined or missing canonical batch.
    if (replica.store.pending().some((entry) => entry.batch === counter))
      throw new Error("Records upload is unconfirmed after reading the relay head");
  }
};
