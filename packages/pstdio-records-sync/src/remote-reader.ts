import { InvalidRecordUpdateError, type Meta, type OrderedBatch } from "pstdio-records";
import { openBlob, openSummary, openUpdate, UnreadableSyncData } from "pstdio-sync/encryption";
import type { ReadResult, StoredUpdate } from "pstdio-sync-contracts";
import { collectBatchAssetUses } from "./asset-wire";
import { InvalidRecordsPayloadError } from "./decoder/errors";
import { adoptLatestState, publishLatestState, type StateInput } from "./latest-state";
import { withObjectSlot } from "./object-requests";
import { decode, decodeBatch, decodeUpdatePayload, summarySchema } from "./wire";

const openSealed = async (input: StateInput, read: () => Promise<Uint8Array>) => {
  input.signal.throwIfAborted();
  try {
    const bytes = await read();
    input.signal.throwIfAborted();
    return bytes;
  } catch (error) {
    input.signal.throwIfAborted();
    if (error instanceof UnreadableSyncData) throw new InvalidRecordsPayloadError(error);
    throw error;
  }
};
const openBatch = async (input: StateInput, update: StoredUpdate) => {
  const bytes = await openSealed(input, () => openUpdate(input.space, input.documentId, update));
  return decodeUpdatePayload(bytes, update.sequence, input.signal);
};
const readBatch = async (input: StateInput, update: StoredUpdate) => {
  const value = await openBatch(input, update);
  if (value.type === "batch") return value.batch;
  // Fetch and provider failures retry this sequence, outside invalid authenticated wire classification.
  const encrypted = await withObjectSlot(input.origin, input.signal, () => input.relay.blobs!.get(value.blobId));
  const bytes = await openSealed(input, () => openBlob(input.space, value.blobId, encrypted));
  return decodeBatch(bytes, update.sequence, input.signal);
};

const knownState = (meta: Meta) => meta.relayStateId !== null || meta.manifest !== null || meta.epoch > 0;
const requireKnownStream = (meta: Meta, result: ReadResult) => {
  if (result.state) return;
  if (knownState(meta)) throw new Error("Relay canonical state disappeared");
  if (meta.joined && meta.appliedSeq > result.lastSequence) throw new Error("Relay canonical head moved backward");
};

const joinObservedStream = async (input: StateInput, result: ReadResult) => {
  const observed = result.state
    ? summarySchema.parse(decode(await openSummary(input.space, input.documentId, result.state)))
    : undefined;
  if (observed && observed.upToSeq !== result.state!.through) throw new Error("State summary position mismatch");
  await input.replica.prepareJoin(
    {
      epoch: observed?.epoch ?? 0,
      manifest: result.state?.stateId ?? null,
      headSequence: result.lastSequence,
    },
    input.signal,
  );
  input.replica.markJoined();
  await input.replica.store.durable();
};

const alignState = async (input: StateInput, result: ReadResult) => {
  const { replica } = input;
  const meta = replica.meta();
  const empty = !result.state && result.lastSequence === 0;
  if (empty && (meta.appliedSeq > 0 || knownState(meta))) {
    if (input.readOnly) throw new Error("Relay canonical history disappeared during discovery");
    if (meta.quarantined.length) throw new Error("Incomplete replica cannot rebuild the relay");
    await publishLatestState(input, null, true);
    return true;
  }
  requireKnownStream(meta, result);
  if (!empty && !meta.joined && meta.appliedSeq > 0) {
    if (meta.quarantined.length) throw new Error("Incomplete local data cannot join as a canonical copy");
    await joinObservedStream(input, result);
    return true;
  }
  if (!result.state) return false;
  const summary = summarySchema.parse(decode(await openSummary(input.space, input.documentId, result.state)));
  if (summary.upToSeq !== result.state.through) throw new Error("State summary position mismatch");
  if (meta.joined && meta.appliedSeq > result.lastSequence && summary.epoch === meta.epoch)
    throw new Error("Relay canonical head moved backward");
  // The join-intent marker can survive an interrupted initial download. Only a
  // previously accepted canonical position/epoch can be rebased as an old stream.
  const refound = meta.joined && (meta.epoch > 0 || meta.appliedSeq > 0) && summary.epoch !== meta.epoch;
  const repairsQuarantine = meta.quarantined.some((sequence) => sequence <= result.state!.through);
  // A founded state can contain every record at sequence zero. A fresh replica at
  // zero still needs that epoch's pages before it can consider itself caught up.
  if (
    summary.epoch === meta.epoch &&
    !repairsQuarantine &&
    result.status !== "state-required" &&
    meta.appliedSeq >= result.state.through
  )
    return false;
  // Persist the target-stream identity before adopting its canonical data. Otherwise the next
  // read mistakes that adopted state for local-only data and repeatedly imports it.
  replica.markJoined();
  await replica.store.durable();
  await adoptLatestState(input, result.state, refound);
  return true;
};

const applyOrderedUpdate = (input: StateInput, batch: OrderedBatch) => {
  input.signal.throwIfAborted();
  input.replica.applyBatches([batch], "remote", { joined: true });
};
const ingestBatchAssets = async (input: StateInput, batch: Awaited<ReturnType<typeof readBatch>>) => {
  input.signal.throwIfAborted();
  if (!batch.assets.length) return;
  if (!input.assets) throw new Error("Records asset transport is unavailable");
  // Provider I/O is outside authenticated malformed-wire classification and retries this position.
  const uses = await collectBatchAssetUses(batch.saves, input.signal);
  await input.assets.ingest(uses, batch.assets, input.signal);
  input.signal.throwIfAborted();
};

const durableBytes = async (input: StateInput, update: StoredUpdate) => {
  await input.replica.store.durable();
  return (update.payload.length * 3) / 4;
};

/** Optional live bytes never quarantine or advance a cursor until they fully decode. */
export const applyInlineUpdate = async (input: StateInput, update: StoredUpdate) => {
  let batch: Awaited<ReturnType<typeof readBatch>>;
  try {
    const value = await openBatch(input, update);
    if (value.type === "blob") return undefined;
    batch = value.batch;
  } catch (error) {
    input.signal.throwIfAborted();
    if (!(error instanceof InvalidRecordsPayloadError)) throw error;
    return undefined;
  }
  await ingestBatchAssets(input, batch);
  try {
    applyOrderedUpdate(input, batch);
  } catch (error) {
    if (!(error instanceof InvalidRecordUpdateError)) throw error;
    return undefined;
  }
  return durableBytes(input, update);
};

const applyUpdate = async (input: StateInput, update: StoredUpdate, onError?: (error: unknown) => void) => {
  const { replica } = input;
  const current = replica.meta();
  if (update.sequence <= current.appliedSeq) return 0;
  if (update.sequence !== current.appliedSeq + 1) throw new Error("Relay sequence gap");
  let batch: Awaited<ReturnType<typeof readBatch>>;
  try {
    batch = await readBatch(input, update);
  } catch (error) {
    input.signal.throwIfAborted();
    if (!(error instanceof InvalidRecordsPayloadError)) throw error;
    replica.store.commit({
      meta: { joined: true, appliedSeq: update.sequence, quarantined: [...current.quarantined, update.sequence] },
    });
    await replica.store.durable();
    onError?.(error);
    return 0;
  }
  await ingestBatchAssets(input, batch);
  applyOrderedUpdate(input, batch);
  return durableBytes(input, update);
};

/** Drain a contiguous relay tail; adopt complete states before crossing a pruned gap. */
export const readRemote = async (input: StateInput, onError?: (error: unknown) => void) => {
  if (input.replica.meta().legacy) throw new Error("Converted space awaits project cutover");
  let bytesRead = 0;
  for (;;) {
    input.signal.throwIfAborted();
    const result = await input.relay.read(input.replica.meta().appliedSeq);
    if (await alignState(input, result)) continue;
    if (result.status === "state-required") throw new Error("Relay history has no complete latest state");
    for (const update of result.updates) bytesRead += await applyUpdate(input, update, onError);
    if (result.more) continue;
    if (input.replica.meta().appliedSeq !== result.lastSequence) throw new Error("Relay tail incomplete");
    input.replica.markJoined();
    if (input.replica.meta().relayStateId !== (result.state?.stateId ?? null))
      input.replica.store.commit({ meta: { relayStateId: result.state?.stateId ?? null } });
    await input.replica.store.durable();
    return { state: result.state, bytesRead };
  }
};
