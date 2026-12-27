import { openState, type SyncSpace, sealBlob, sealState } from "pst-sync/encryption";
import { DocumentBlobsMissing, type DocumentRelay } from "pst-sync/relay";
import type { StateInfo } from "pst-sync-contracts";
import { BUCKETS, type PageRecord, type Replica } from "pstdio-records";
import {
  allPageRoots,
  downloadPage,
  invalidateMissingPages,
  preparePageAssets,
  rememberPageAssets,
  retirePageAssets,
} from "./asset-pages";
import type { RecordsAssetTransport } from "./asset-types";
import { decodeBudget } from "./decoder/budget";
import { prepareNativeReset, recordNativeReset } from "./native-state";
import { withObjectSlot } from "./object-requests";
import { decode, encode, type Manifest, manifestSchema } from "./wire";

export interface StateInput {
  replica: Replica;
  space: SyncSpace;
  documentId: string;
  relay: DocumentRelay;
  origin: string;
  signal: AbortSignal;
  assets?: RecordsAssetTransport;
  /** Discovery clients must not refound missing canonical history. */
  readOnly?: boolean;
}
const buckets = Array.from({ length: BUCKETS }, (_, index) => index);
const object = <T>(input: StateInput, work: () => Promise<T>) => withObjectSlot(input.origin, input.signal, work);
const pageWave = async <T>(
  input: StateInput,
  buckets: number[],
  work: (wave: StateInput, bucket: number) => Promise<T>,
) => {
  input.signal.throwIfAborted();
  const stopped = new AbortController();
  const wave = { ...input, signal: AbortSignal.any([input.signal, stopped.signal]) };
  const results: T[] = [];
  let failed = false;
  let failure: unknown;
  // Every admitted worker resolves here before the primary failure escapes this owner.
  await Promise.all(
    buckets.map(async (bucket, index) => {
      try {
        wave.signal.throwIfAborted();
        results[index] = await work(wave, bucket);
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
          stopped.abort(error);
        }
      }
    }),
  );
  input.signal.throwIfAborted();
  if (failed) throw failure;
  return results;
};

export const adoptLatestState = async (input: StateInput, state: StateInfo, refound: boolean | "converted-peer") => {
  input.signal.throwIfAborted();
  const { replica, relay, space, documentId } = input;
  const manifest = manifestSchema.parse(
    decode(await openState(space, documentId, state, await object(input, () => relay.state(state)))),
  );
  input.signal.throwIfAborted();
  if (manifest.upToSeq !== state.through) throw new Error("State position mismatch");
  const meta = replica.meta();
  if (manifest.epoch < meta.epoch) throw new Error("Relay canonical epoch moved backward");
  const mine = meta.pages;
  // Tail updates can change a bucket without changing its last published page ID.
  // Restore that base before adoption clears dirty flags and replays the tail.
  const dirty = new Set(meta.dirty);
  const changed = buckets.filter(
    (bucket) => refound || dirty.has(bucket) || manifest.pages[String(bucket)] !== mine[String(bucket)],
  );
  const records: PageRecord[] = [];
  // Bound both the physical request count and the number of decoded pages retained per wave.
  for (let index = 0; index < changed.length; index += 16) {
    const pages = await pageWave(input, changed.slice(index, index + 16), async (wave, bucket) => {
      const id = manifest.pages[String(bucket)];
      if (!id) return [];
      return (await downloadPage(wave, bucket, id)).records;
    });
    for (const page of pages) records.push(...page);
  }
  // Restore exact associations even when an unchanged canonical page needs no row reapplication.
  await allPageRoots(input, manifest.pages);
  input.signal.throwIfAborted();
  const adoption = {
    ...manifest,
    buckets: changed,
    records,
    manifest: state.stateId,
    baseStateId: state.baseStateId,
    relayStateId: state.stateId,
    refound: !!refound,
  };
  if (refound === "converted-peer") {
    if (!replica.tryAdoptConvertedPeer(adoption)) return false;
  } else await replica.adopt(adoption, input.signal);
  await replica.store.durable();
  input.signal.throwIfAborted();
  await retirePageAssets(replica.store, mine, manifest.pages);
  return true;
};

const uploadPages = async (
  input: StateInput,
  dirty: number[],
  reset: boolean,
  snapshot: Map<number, PageRecord[]>,
  previous: Record<string, string>,
) => {
  const pages: Record<string, string> = reset ? {} : { ...previous };
  const records: PageRecord[] = [];
  for (let index = 0; index < dirty.length; index += 16)
    await pageWave(input, dirty.slice(index, index + 16), async (wave, bucket) => {
      const rows = (snapshot.get(bucket) ?? []).map((row) => {
        if (!reset) return row;
        return {
          ...row,
          rev: 0,
          stamps: Object.fromEntries(Object.entries(row.stamps).map(([path, stamp]) => [path, [0, stamp[1]]])),
        } as PageRecord;
      });
      if (reset) records.push(...rows);
      if (!rows.length) {
        delete pages[String(bucket)];
        return;
      }
      const assets = await preparePageAssets(wave, rows);
      wave.signal.throwIfAborted();
      const blob = await sealBlob(wave.space, encode(assets.length ? { format: 2, records: rows, assets } : rows));
      wave.signal.throwIfAborted();
      await object(wave, () => wave.relay.blobs!.put(blob.blobId, blob.bytes));
      wave.signal.throwIfAborted();
      await rememberPageAssets(wave.replica.store, blob.blobId, bucket, assets);
      wave.signal.throwIfAborted();
      pages[String(bucket)] = blob.blobId;
    });
  return { pages, records };
};

const replaceState = async (
  input: StateInput,
  pages: Record<string, string>,
  envelope: Awaited<ReturnType<typeof sealState>>,
) => {
  try {
    return await input.relay.replace(envelope);
  } catch (error) {
    if (error instanceof DocumentBlobsMissing) await invalidateMissingPages(input, pages, error.blobIds);
    throw error;
  }
};

/** Publish a complete copy before retiring any durable dirty-page metadata. */
export const publishLatestState = async (
  input: StateInput,
  baseStateId: string | null,
  mode: boolean | "repair" = false,
  beforeReplace?: (stateId: string) => Promise<void>,
) => {
  const { replica, space, documentId } = input;
  const reset = mode === true;
  await replica.store.durable();
  const meta = replica.meta();
  if (meta.quarantined.length) return false;
  if (!mode && meta.appliedSeq <= meta.manifestUpTo) return false;
  const dirty = reset || !meta.manifest ? buckets : [...meta.dirty];
  // Capture all page contents before yielding: their positions must match this manifest.
  const snapshot = new Map(dirty.map((bucket) => [bucket, replica.pageRecords(bucket)]));
  const { pages, records } = await uploadPages(input, dirty, reset, snapshot, meta.pages);
  const manifest: Manifest = {
    format: 2,
    epoch: reset ? meta.epoch + 1 : meta.epoch,
    upToSeq: reset ? 0 : meta.appliedSeq,
    upToPos: reset ? 0 : meta.appliedPos,
    devices: reset ? {} : { ...meta.devices },
    pages,
  };
  const { pages: _pages, upToPos: _position, ...summary } = manifest;
  const controlBytes = decodeBudget("control");
  const stateBytes = encode(manifest, controlBytes);
  const envelope = await sealState(space, documentId, {
    baseStateId,
    through: manifest.upToSeq,
    state: stateBytes,
    summary: encode(summary, controlBytes),
    blobIds: await allPageRoots(input, pages),
  });
  await beforeReplace?.(envelope.stateId);
  const native = reset ? await prepareNativeReset(input, manifest, envelope.stateId, stateBytes, records) : undefined;
  try {
    input.signal.throwIfAborted();
    if (native && !native.assertCurrent()) return false;
    const replaced = await replaceState(input, pages, envelope);
    // A definitive external result is recorded even if cancellation arrived while replace was in flight.
    await recordNativeReset(input, native, replaced ? "reported-won" : "not-won");
    if (!replaced) return false;
    if (reset)
      await replica.adopt(
        {
          ...manifest,
          buckets,
          records,
          manifest: envelope.stateId,
          relayStateId: envelope.stateId,
          refound: true,
        },
        input.signal,
      );
    else
      replica.store.commit({
        meta: {
          manifest: envelope.stateId,
          relayStateId: envelope.stateId,
          manifestUpTo: manifest.upToSeq,
          tailBytes: Math.max(0, replica.meta().tailBytes - meta.tailBytes),
          pages,
          // A concurrent canonical apply must retain all its dirty buckets for the next snapshot.
          dirty:
            replica.meta().appliedSeq === meta.appliedSeq && replica.meta().epoch === meta.epoch
              ? []
              : replica.meta().dirty,
        },
      });
    await replica.store.durable();
    await retirePageAssets(replica.store, meta.pages, pages);
    return true;
  } finally {
    native?.release();
  }
};
