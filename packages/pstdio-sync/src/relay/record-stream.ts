import type { ReadResult, StateInfo, StoredUpdate } from "pstdio-sync-contracts";
import { sealBlob, sealState, sealUpdate } from "../encryption";
import { latestStateLimits } from "./document-sync";
import { createBridgeDownload } from "./project-upgrade";
import { type AssetUploadMode, createRecordAssets } from "./record-assets";
import { encodeRecordFrame, type RecordFrame, recordFrameCost } from "./record-frames";
import { checkRecordStreamPage, createRecordStreamDownload } from "./record-stream-download";
import { createRecordStreamReader } from "./record-stream-reader";
import type { RecordBytes, RecordStreamCursor, RecordStreamInput, RecordStreamStore } from "./record-stream-types";
import { retainRecordSourceFrames, retainRecordSourceMap, withSourceRecovery } from "./source-recovery";
import { recordAssetNames } from "./transfer-progress";

// Room for the frame header and encryption under the relay's 1 MiB update limit.
export const recordFrameLimit = 768 * 1024;
const chunkLimit = 4 * 1024 * 1024;

const splitRecords = (records: RecordBytes[], limit: number) => {
  const chunks: RecordBytes[][] = [];
  let size = 0;
  for (const record of records) {
    const cost = recordFrameCost(record.recordId, record.bytes);
    if (!chunks.length || size + cost > limit) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)!.push(record);
    size += cost;
  }
  return chunks;
};

const addFrames = (remote: Map<string, Uint8Array[]>, frames: (RecordFrame | null)[]) => {
  for (const record of frames.flatMap((frame) => frame?.records ?? []))
    remote.set(record.recordId, [...(remote.get(record.recordId) ?? []), record.bytes]);
  return remote;
};

const checkpointDescription = (
  snapshot: Awaited<ReturnType<RecordStreamInput["store"]["snapshot"]>>,
  format: RecordStreamInput["store"]["recordFormat"],
  chunks: { blobId: string; byteLength: number }[],
) => {
  const encoder = new TextEncoder();
  const bytes = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  return {
    bytes,
    payload: {
      state: encoder.encode(JSON.stringify({ version: 1, ...(format && { format }), chunks })),
      summary: encoder.encode(
        JSON.stringify({
          records: snapshot.records.length,
          bytes,
          ...(format && { format, receiptRoot: snapshot.receiptRoot ?? null }),
        }),
      ),
    },
  };
};
// A founding state can hold records that no update carries; every device loads it once. Yjs states
// cannot prove which edits they cover, so every changed one is loaded and compared. An ordered
// compaction proves coverage with its receipt root instead; replacing canonical state from it
// would drop accepted saves it omits.
const loadsState = (cursor: RecordStreamCursor, state: StateInfo | null, format: RecordStreamStore["recordFormat"]) =>
  !!state && state.stateId !== cursor.stateId && (state.baseStateId === null || !format);

const withState = async (
  reader: ReturnType<typeof createRecordStreamReader>,
  cursor: RecordStreamCursor,
  state: StateInfo | null,
) => {
  if (
    !state ||
    (state.stateId === cursor.stateId &&
      (cursor.receiptStateId === undefined || cursor.receiptStateId === state.stateId))
  )
    return cursor;
  const summary = await reader.summary(state);
  return {
    ...cursor,
    stateId: state.stateId,
    through: state.through,
    pendingBytes: 0,
    stateBytes: summary.bytes,
    ...(summary.receiptRoot === undefined ? {} : { receiptRoot: summary.receiptRoot, receiptStateId: state.stateId }),
  };
};
const updateBytes = (cursor: RecordStreamCursor, updates: StoredUpdate[], byteLengths: number[]) =>
  updates.reduce((sum, update, index) => (update.sequence > cursor.through ? sum + byteLengths[index]! : sum), 0);

const recordFiles = (input: RecordStreamInput) =>
  createRecordAssets({
    space: input.space,
    assets: input.assets,
    blobs: input.relay.blobs,
    references: input.store.references,
    progress: input.fileProgress,
  });

// Checkpoint only a complete copy whose retained tail would cost more to replay.
const checkpointDue = (cursor: RecordStreamCursor, limits: typeof latestStateLimits) =>
  !cursor.skipped &&
  cursor.after > cursor.through &&
  (cursor.pendingBytes > Math.max(limits.bytes, cursor.stateBytes) ||
    (cursor.after - cursor.through > limits.updates && cursor.stateBytes <= limits.bytes));

const isCompleteCopy = (cursor: RecordStreamCursor, incomplete: boolean) => !incomplete && !cursor.skipped;

/** Uploads a snapshot as the next latest state. Null when the relay kept another state or saves wait first. */
const uploadLatestState = async (
  input: RecordStreamInput,
  files: ReturnType<typeof recordFiles>,
  cursor: RecordStreamCursor,
  upload: AssetUploadMode,
) => {
  const { space, documentId, relay, store } = input;
  const format = store.recordFormat;
  const found = upload !== "reuse";
  const snapshot = await store.snapshot({ found, relayEmpty: found });
  if (!found && snapshot.outbox) return null;
  const chunks = [];
  const assetBlobs = new Set<string>();
  for (const records of splitRecords(snapshot.records, chunkLimit)) {
    const current = records.flatMap((record) => snapshot.assets.get(record.recordId) ?? []);
    const assets = await files.upload(current, upload, recordAssetNames(records, format));
    for (const reference of assets) assetBlobs.add(reference.blobId);
    const sealed = await sealBlob(space, encodeRecordFrame({ records, assets, format }));
    await relay.blobs!.put(sealed.blobId, sealed.bytes);
    chunks.push({ blobId: sealed.blobId, byteLength: sealed.bytes.length });
  }
  const through = found ? 0 : cursor.after;
  const { bytes, payload } = checkpointDescription(snapshot, format, chunks);
  const state = await sealState(space, documentId, {
    baseStateId: found ? null : cursor.stateId,
    through,
    ...payload,
    blobIds: [...new Set([...chunks.map((chunk) => chunk.blobId), ...assetBlobs, ...(snapshot.blobIds ?? [])])],
  });
  if (!(await relay.replace(state).catch(files.missing))) return null;
  const next = {
    joined: true,
    after: through,
    stateId: state.stateId,
    through,
    pendingBytes: 0,
    stateBytes: bytes,
    skipped: false,
  };
  return { next, outbox: found ? snapshot.outbox : 0 };
};

/**
 * Syncs every record of one owner through one encrypted relay document (ADR 0102). Each relay
 * update is one local save. Every changed latest state is merged once, so retained local records
 * repair missing edits even when the state claims to cover updates this device already read.
 */
export const createRecordStreamSync = (input: RecordStreamInput) => {
  const { space, documentId, relay, store, limits = latestStateLimits } = input;
  const format = store.recordFormat;
  const files = recordFiles(input);
  let incomplete = false;
  let downloaded = false;
  let writable = true;
  let awaitingRestore = false;
  const rejected = new Set<string>();
  const quarantine = async (failure: Parameters<RecordStreamInput["quarantine"]>[0]) => {
    incomplete = true;
    if (rejected.has(failure.id)) return;
    await input.quarantine(failure);
    rejected.add(failure.id);
  };
  const reader = createRecordStreamReader({ ...input, files, quarantine, recordFormat: format });
  const download = createRecordStreamDownload(reader, relay);
  const skippedRecords = async (recordIds: string[]) => {
    for (const recordId of recordIds)
      await quarantine({ kind: "update", id: `record:${recordId}`, envelope: { recordId } });
  };

  /**
   * Merges a changed latest state and queues edits it lacks. Its summary counts records and bytes,
   * which cannot prove edit coverage. Null when unreadable, leaving the cursor for the next pass.
   */
  const load = async (cursor: RecordStreamCursor, state: StateInfo) => {
    downloaded = false;
    const frames = await reader.openLatest(state);
    if (!frames) return null;
    const received = await download({ remote: addFrames(new Map(), frames), after: state.through, state });
    if (!received) return null;
    // Include the retained tail before comparing local edits, so a compaction behind this device's
    // cursor does not queue repairs for edits that are still present in relay updates.
    const { remote, snapshot, frames: tail, updates, after, state: latest, skipped, pendingBytes } = received;
    const next = { ...(await withState(reader, cursor, latest)), after, skipped, pendingBytes };
    const {
      rejected,
      rejectedFrames,
      cursor: saved,
    } = await withSourceRecovery(
      () => store.merge(snapshot, "repair", next, tail),
      (error) => retainRecordSourceMap(input, remote, error, quarantine),
    );
    await skippedRecords(rejected);
    for (const index of rejectedFrames)
      await quarantine({ kind: "update", id: updates[index]!.updateId, envelope: updates[index] });
    return saved;
  };

  const applyPage = async (cursor: RecordStreamCursor, result: Extract<ReadResult, { status: "updates" }>) => {
    const updates = checkRecordStreamPage(result, cursor.after);
    if (updates.length) downloaded = false;
    const next = await withState(reader, cursor, result.state);
    if (!updates.length && next === cursor) return cursor;
    const { frames, byteLengths } = await reader.openFrames(updates);
    const { rejected, cursor: applied } = await withSourceRecovery(
      () =>
        store.apply(frames, {
          ...next,
          after: updates.at(-1)?.sequence ?? cursor.after,
          pendingBytes: next.pendingBytes + updateBytes(next, updates, byteLengths),
        }),
      (error) => retainRecordSourceFrames(input, frames, error, quarantine),
    );
    for (const index of rejected)
      await quarantine({ kind: "update", id: updates[index]!.updateId, envelope: updates[index] });
    return applied;
  };

  const lost = (cursor: RecordStreamCursor, result: ReadResult) =>
    (!result.state && result.lastSequence === 0 && !!cursor.stateId) ||
    (result.status === "state-required" && !result.state);

  /** Founding and replaced states are loaded; so is an ordered state covering decisions this device lacks. */
  const mustLoad = async (cursor: RecordStreamCursor, result: Extract<ReadResult, { status: "updates" }>) => {
    if (loadsState(cursor, result.state, format)) return true;
    const state = result.state;
    if (!state || state.stateId === cursor.stateId || state.through > cursor.after || !store.coversReceipts)
      return false;
    // Records adopted from an incomplete state lack saves a later complete state covers.
    return !(await store.coversReceipts((await reader.summary(state)).receiptRoot ?? null));
  };

  const finishRead = async (cursor: RecordStreamCursor, head: number, upgraded: boolean) => {
    if (upgraded && cursor.after === head && isCompleteCopy(cursor, incomplete)) await relay.bridge?.complete(head);
    return cursor;
  };

  /** Applies everything the relay holds after the cursor, a page per transaction. Null when the relay lost the stream. */
  const read = async (start: RecordStreamCursor, upgraded: boolean): Promise<RecordStreamCursor | null> => {
    let cursor = start;
    while (true) {
      const result = await relay.read(cursor.after);
      if (lost(cursor, result)) return null;
      if (result.status === "state-required" || (await mustLoad(cursor, result))) {
        const loaded = await load(cursor, result.state!);
        if (!loaded) return cursor;
        cursor = loaded;
        continue;
      }
      if (result.state && result.state.stateId !== cursor.stateId && result.state.through < cursor.after) {
        // A peer compacted only part of our known tail. Replay the remaining updates to rebuild
        // their byte count from the new base; their exact receipts make the replay idempotent.
        cursor = { ...(await withState(reader, cursor, result.state)), after: result.state.through };
        continue;
      }
      cursor = await applyPage(cursor, result);
      if (!result.more) return finishRead(cursor, result.lastSequence, upgraded);
    }
  };

  /**
   * Uploads every record as a latest state. A founding state starts or restarts the stream; a
   * compaction state needs every local save on the relay first. Null when it was not replaced.
   * A first founding resumes after the files an interrupted attempt finished; a lost stream sends all.
   */
  const publish = async (cursor: RecordStreamCursor, upload: AssetUploadMode) => {
    const uploaded = await uploadLatestState(input, files, cursor, upload).catch(async (error: unknown) => {
      // Releasing the staged state must never replace the upload error.
      await Promise.resolve(store.discard?.()).catch(() => {});
      throw error;
    });
    if (!uploaded) await store.discard?.();
    // Every device loads a founding state, so the saves it includes need no separate upload.
    return uploaded && ((await store.published(uploaded.next, uploaded.outbox)) ?? uploaded.next);
  };

  /** Sends the oldest saved local changes as one update. False when nothing was waiting. */
  const push = async () => {
    const entries = await store.outbox(recordFrameLimit);
    if (!entries.length) return false;
    const records = entries.flatMap((entry) => entry.records);
    const assets = await files.upload(
      entries.flatMap((entry) => entry.assets),
      "resume",
      recordAssetNames(records, format),
    );
    let frame = encodeRecordFrame({ records, assets, format });
    const blobIds = assets.map((reference) => reference.blobId);
    // One save larger than an update travels as a blob, so it still arrives as one unit (R4). The
    // blob keeps the file references too: thousands of them would not fit in the update either.
    if (frame.length > recordFrameLimit) {
      const sealed = await sealBlob(space, frame);
      await relay.blobs!.put(sealed.blobId, sealed.bytes);
      const pointer = { blobId: sealed.blobId, byteLength: sealed.bytes.length };
      frame = encodeRecordFrame({ records: [], assets: [], blob: pointer, format });
      blobIds.push(sealed.blobId);
    }
    await relay.update(await sealUpdate(space, documentId, frame, blobIds)).catch(files.missing);
    await store.sent(
      entries.at(-1)!.sequence,
      entries.map((entry) => entry.sequence),
    );
    return true;
  };

  /**
   * A device's first sync: the first device with records founds the stream, later ones adopt it.
   * Null while the stream does not exist and this device has nothing to found it with.
   */
  const join = async (cursor: RecordStreamCursor) => {
    let first = await relay.read(0);
    if (!first.state && first.lastSequence === 0) {
      if (!writable || !isCompleteCopy(cursor, incomplete) || !(await store.hasRecords())) return null;
      const founded = await publish(cursor, "resume");
      if (founded) return founded;
      // The winning founding state was published after our empty read.
      first = await relay.read(0);
    }
    const downloaded = await download(undefined, first);
    if (!downloaded) return null;
    const { remote, snapshot, frames, updates, after, state, skipped, pendingBytes } = downloaded;
    // An older-format stream without an authenticated founding state cannot supply this
    // client's order identity. Keep local work pending and the unreadable frames retained.
    if (format && !state && skipped) return null;
    const joined = {
      ...(await withState(reader, cursor, state)),
      joined: true,
      after,
      pendingBytes,
      skipped: cursor.skipped || skipped,
    };
    // The tail stays separate from the state's records, so each save is checked whole (R4).
    const {
      rejected,
      rejectedFrames,
      cursor: saved,
    } = await withSourceRecovery(
      () => store.merge(snapshot, "adopt", joined, frames),
      (error) => retainRecordSourceMap(input, remote, error, quarantine),
    );
    await skippedRecords(rejected);
    for (const index of rejectedFrames)
      await quarantine({ kind: "update", id: updates[index]!.updateId, envelope: updates[index] });
    return saved;
  };

  /** One pass after reading: restart a lost stream, send saved changes, then compact. Null when done. */
  const send = async (cursor: RecordStreamCursor | null, previous: RecordStreamCursor) => {
    // The relay lost this stream. Any device with a full copy uploads it again (R3).
    if (!cursor) return isCompleteCopy(previous, incomplete) ? ((await publish(previous, "resend")) ?? previous) : null;
    if (await push()) return cursor;
    // A device that set data aside never claims to cover it, even to republish its receipts.
    if (incomplete || cursor.skipped) return null;
    if (!checkpointDue(cursor, limits) && !(await store.checkpointPending?.())) return null;
    return publish(cursor, "reuse");
  };

  const bridge = createBridgeDownload(relay, async (upgraded) => {
    writable = !upgraded && ((await input.canWrite?.()) ?? true);
    await store.connect?.(space, relay);
    let cursor: RecordStreamCursor | null = await store.open();
    if (cursor.skipped) incomplete = true;
    if (!cursor.joined) cursor = await join(cursor);
    while (cursor) {
      const received = await read(cursor, upgraded);
      // A joined reader may hold the last copy, but only a writer can restore the missing stream.
      awaitingRestore = !received && !writable && (upgraded || input.trackReadOnlyChanges === true);

      const next: RecordStreamCursor | null = writable ? await send(received, cursor) : null;
      if (!next) break;
      cursor = next;
    }
    downloaded = !incomplete && !awaitingRestore;
  });
  return {
    synchronize: bridge.synchronize,
    status: async () => ({
      downloaded,
      pending:
        awaitingRestore ||
        ((bridge.upgraded() || writable || input.trackReadOnlyChanges === true) && (await store.pending())),
      needsAttention: incomplete || bridge.upgraded(),
    }),
  };
};
