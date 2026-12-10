import { BUCKETS, type PageRecord, type Replica } from "pstdio-records";
import { openBlob, openState, type SyncSpace, sealBlob, sealState } from "pstdio-sync/encryption";
import type { DocumentRelay } from "pstdio-sync/relay";
import type { StateInfo } from "pstdio-sync-contracts";
import { withObjectSlot } from "./object-requests";
import { decode, decodePage, encode, type Manifest, manifestSchema } from "./wire";

export interface StateInput {
  replica: Replica;
  space: SyncSpace;
  documentId: string;
  relay: DocumentRelay;
  origin: string;
  signal: AbortSignal;
}
const buckets = Array.from({ length: BUCKETS }, (_, index) => index);
const object = <T>(input: StateInput, work: () => Promise<T>) => withObjectSlot(input.origin, input.signal, work);

export const adoptLatestState = async (input: StateInput, state: StateInfo, refound: boolean) => {
  const { replica, relay, space, documentId } = input;
  const manifest = manifestSchema.parse(
    decode(await openState(space, documentId, state, await object(input, () => relay.state(state)))),
  );
  if (manifest.upToSeq !== state.through) throw new Error("State position mismatch");
  const mine = replica.meta().pages;
  const changed = buckets.filter((bucket) => refound || manifest.pages[String(bucket)] !== mine[String(bucket)]);
  const records: PageRecord[] = [];
  // Bound both the physical request count and the number of decoded pages retained per wave.
  for (let index = 0; index < changed.length; index += 16) {
    const pages = await Promise.all(
      changed.slice(index, index + 16).map(async (bucket) => {
        const id = manifest.pages[String(bucket)];
        if (!id) return [];
        return decodePage(await openBlob(space, id, await object(input, () => relay.blobs!.get(id))));
      }),
    );
    for (const page of pages) records.push(...page);
  }
  replica.adopt({
    ...manifest,
    buckets: changed,
    records,
    manifest: state.stateId,
    relayStateId: state.stateId,
    refound,
  });
  await replica.store.durable();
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
    await Promise.all(
      dirty.slice(index, index + 16).map(async (bucket) => {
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
        const blob = await sealBlob(input.space, encode(rows));
        await object(input, () => input.relay.blobs!.put(blob.blobId, blob.bytes));
        pages[String(bucket)] = blob.blobId;
      }),
    );
  return { pages, records };
};

/** Compare-and-swap a complete canonical copy. Dirty buckets are restored on every failed publish. */
export const publishLatestState = async (input: StateInput, baseStateId: string | null, reset = false) => {
  const { replica, space, documentId, relay } = input;
  await replica.store.durable();
  const meta = replica.meta();
  if (meta.quarantined.length) return false;
  if (!reset && meta.appliedSeq <= meta.manifestUpTo) return false;
  const dirty = reset || !meta.manifest ? buckets : [...meta.dirty];
  replica.store.commit({ meta: { dirty: [] } });
  await replica.store.durable();
  let published = false;
  try {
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
    const envelope = await sealState(space, documentId, {
      baseStateId,
      through: manifest.upToSeq,
      state: encode(manifest),
      summary: encode(summary),
      blobIds: Object.values(pages),
    });
    if (!(await relay.replace(envelope))) return false;
    if (reset)
      replica.adopt({
        ...manifest,
        buckets,
        records,
        manifest: envelope.stateId,
        relayStateId: envelope.stateId,
        refound: true,
      });
    else
      replica.store.commit({
        meta: { manifest: envelope.stateId, relayStateId: envelope.stateId, manifestUpTo: manifest.upToSeq, pages },
      });
    await replica.store.durable();
    published = true;
    return true;
  } finally {
    if (!published) {
      replica.store.commit({ meta: { dirty: [...new Set([...replica.meta().dirty, ...dirty])] } });
      await replica.store.durable();
    }
  }
};
